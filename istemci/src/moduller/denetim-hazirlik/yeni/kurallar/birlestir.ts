import type { Depo, Denetim, IcYurutme, OzTuru, Profil, ProgramKodu } from '../tipler.ts';
import { dofSonGunuEsitle } from './denetim-takvimi.ts';
import { icSonucYaz } from './ic-denetim.ts';

// Aynı kaydı iki kişi yazınca üç yönlü birleştirme. temel: ikisinin de gördüğü hâl; benim: bu ekran; onlarin: önce kaydedilen.
// Yalnız bir tarafın değiştirdiği alan o tarafındır. İkisi farklı yazdıysa kayıtta önce kaydedilen kalır, öteki değer kaybolmaz:
// çakışma olarak döner ve kişiye gösterilir. Saf işlevdir, girdileri değiştirmez.

// Yol parçası: nesne anahtarı, kimlikli listede "#kimlik", kimliksiz listede "@sıra".
export type Yol = readonly string[];
// alan: ikisi farklı yazdı. silinmedi: bu ekran sildi (ya da açık turu iptal etti), öteki değiştirdi. kaldi: öteki sildi, bu ekran değiştirdi; kayıt durur.
// kapandi: öteki kaydı bitirdi, iptal etti ya da sildi; değer yazılamaz, yalnız gösterilir.
export type CakismaTuru = 'alan' | 'silinmedi' | 'kaldi' | 'kapandi';
export interface CakismaParcasi { yol: Yol; benim: unknown }
// acikTur: çakışma açık öz değerlendirme turundaysa o turun kimliği; sonradan başlayan tura yazılmasın diye tutulur.
export interface Cakisma { anahtar: string; tur: CakismaTuru; parcalar: CakismaParcasi[]; acikTur?: string }
export interface Birlesim<T> { sonuc: T; cakismalar: Cakisma[] }

type Nesne = Record<string, unknown>;
const nesneMi = (v: unknown): v is Nesne => v !== null && typeof v === 'object' && !Array.isArray(v);
const kopya = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);

export function esit(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => esit(x, b[i]));
  if (!nesneMi(a) || !nesneMi(b)) return false;
  const k = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...k].every((x) => esit(a[x], b[x]));
}

const kimlik = (v: unknown): string | null => {
  if (!nesneMi(v)) return null;
  return typeof v['id'] === 'string' ? v['id'] : typeof v['pid'] === 'string' ? v['pid'] : null;
};
const kimlikliMi = (l: readonly unknown[]): boolean => l.every((x) => kimlik(x) !== null) && new Set(l.map(kimlik)).size === l.length;

export function yoldanOku(kok: unknown, yol: Yol): unknown {
  let v = kok;
  for (const p of yol) {
    if (Array.isArray(v)) v = p.startsWith('#') ? v.find((x) => kimlik(x) === p.slice(1)) : v[Number(p.slice(1))];
    else if (nesneMi(v)) v = v[p];
    else return undefined;
  }
  return v;
}

// Değeri yola yazar (undefined siler). Yolun üstü kayıtta yoksa hiçbir şey yazılmaz: silinmiş kayıt geri gelmez.
export function yolaYaz(kok: unknown, yol: Yol, deger: unknown): boolean {
  const son = yol[yol.length - 1];
  const ust = yoldanOku(kok, yol.slice(0, -1));
  if (son === undefined) return false;
  if (Array.isArray(ust)) {
    const i = son.startsWith('#') ? ust.findIndex((x) => kimlik(x) === son.slice(1)) : Number(son.slice(1));
    if (i < 0 || i >= ust.length) {
      if (deger === undefined || !son.startsWith('#')) return false;
      ust.push(kopya(deger));
    } else if (deger === undefined) ust.splice(i, 1);
    else ust[i] = kopya(deger);
    return true;
  }
  if (!nesneMi(ust)) return false;
  if (deger === undefined) Reflect.deleteProperty(ust, son);
  else ust[son] = kopya(deger);
  return true;
}

// Kişinin ekran durumu ve türetilen alanlar çakışma açmaz (eski ekran bunları kayda yazar).
const EKRAN_CALISMA = new Set(['curQ', 'curF', 'cur', 'mode', 'quick', 'dept', 'card', 'flipped', 'stage', 'clause', 'phase', 'chainSel', 'filter', 'docq', 'prepView']);
const EKRAN_UST = new Set(['view', 'prog', 'ux', 'onbHide']);
const EKRAN_KYS = new Set(['sv', 'fl', 'tp', 'tab', 'filter']);
const EKRAN_KAL = new Set(['view', 'filter', 'q', 'month']);
const EKRAN_IC = new Set(['tab', 'cur']);

type Sessiz = 'benim' | 'onlarin' | 'buyuk';
function sessizMi(yol: Yol): Sessiz | null {
  const [a, b, c, d] = yol;
  if (a === undefined) return null;
  if (a === 'updated' || (a === 'pw' && c === 'oz' && d === 'last')) return 'buyuk';
  if (yol.length === 1 && EKRAN_UST.has(a)) return 'benim';
  if (a === 'pw' && yol.length === 3 && c !== undefined) return c === 'wkAnchor' ? 'onlarin' : EKRAN_CALISMA.has(c) ? 'benim' : null;
  if (yol.length === 2 && b !== undefined && ((a === 'kys' && EKRAN_KYS.has(b)) || (a === 'kal' && EKRAN_KAL.has(b)) || (a === 'ic' && EKRAN_IC.has(b)))) return 'benim';
  // İki kişi aynı yürütmeyi bitirirse takvim kaydı tektir (yurutmeleriEsle).
  return a === 'ic' && yol[yol.length - 1] === 'audId' ? 'onlarin' : null;
}

const acikTurMu = (yol: Yol): boolean => yol[0] === 'pw' && yol[2] === 'oz' && yol[3] === 'cur';
const acikTurKimligi = (kok: unknown, yol: Yol): string | undefined => {
  const i = yol.findIndex((p, k) => p === 'cur' && yol[k - 1] === 'oz');
  return i < 0 ? undefined : kimlik(yoldanOku(kok, yol.slice(0, i + 1))) ?? undefined;
};
const puanAnahtari = (v: unknown): 'v' | 'r' | null => (nesneMi(v) && 'n' in v ? ('v' in v ? 'v' : 'r' in v ? 'r' : null) : null);

class Birlestirici {
  readonly cakismalar: Cakisma[] = [];
  private readonly gonderilen: unknown;
  constructor(gonderilen: unknown) { this.gonderilen = gonderilen; }

  cakisma(tur: CakismaTuru, parcalar: CakismaParcasi[]): void {
    this.cakismalar.push({ anahtar: JSON.stringify(parcalar[0]?.yol ?? []), tur, parcalar: parcalar.map((p) => ({ yol: p.yol, benim: kopya(p.benim) })) });
  }

  // İkisi de değiştirdi, değerler farklı.
  private yaprak(benim: unknown, onlarin: unknown, yol: Yol): unknown {
    const s = sessizMi(yol);
    if (s === 'benim') return benim;
    if (s === 'onlarin') return onlarin;
    if (s === 'buyuk') return (benim ?? '') > (onlarin ?? '') ? benim : onlarin;
    // Cevabı kaybolan yazma sunucuya varmış: karşıdaki değer bu ekranın önceki değeridir, yenisi geçer.
    if (this.gonderilen !== undefined && onlarin !== undefined && esit(yoldanOku(this.gonderilen, yol), onlarin)) return benim;
    this.cakisma('alan', [{ yol, benim }]);
    return onlarin;
  }

  deger(temel: unknown, benim: unknown, onlarin: unknown, yol: Yol): unknown {
    if (esit(benim, onlarin) || esit(benim, temel)) return onlarin;
    if (esit(onlarin, temel)) return benim;
    if (acikTurMu(yol) && yol.length === 4) return this.acikTur(temel, benim, onlarin, yol);
    const s = sessizMi(yol);
    if (s === 'benim' || s === 'onlarin') return this.yaprak(benim, onlarin, yol);
    if (nesneMi(benim) && nesneMi(onlarin)) return this.nesne(nesneMi(temel) ? temel : {}, benim, onlarin, yol);
    if (Array.isArray(benim) && Array.isArray(onlarin)) return this.liste(Array.isArray(temel) ? temel : null, benim, onlarin, yol);
    return this.yaprak(benim, onlarin, yol);
  }

  private nesne(temel: Nesne, benim: Nesne, onlarin: Nesne, yol: Yol): unknown {
    const p = puanAnahtari(benim);
    // Puan farklıysa not da aynı sorunundur: başka puanın yanında kalmasın diye soru bütün hâlinde gösterilir.
    if (p !== null && p in onlarin && !esit(benim[p], onlarin[p]) && !esit(benim[p], temel[p]) && !esit(onlarin[p], temel[p])) return this.yaprak(benim, onlarin, yol);
    const sonuc: Nesne = {};
    for (const k of new Set([...Object.keys(onlarin), ...Object.keys(benim)])) {
      // Turun önceki puanı ekrandan türer; asıl puan ayrıca karşılaştırılır.
      const v = p !== null && k === 'pv' ? onlarin[k] ?? benim[k] : this.deger(temel[k], benim[k], onlarin[k], [...yol, k]);
      if (v !== undefined) sonuc[k] = v;
    }
    return sonuc;
  }

  // Bitmiş ya da iptal edilmiş tur geri açılmaz; iki ayrı tur birbirine karışmaz.
  private acikTur(temel: unknown, benim: unknown, onlarin: unknown, yol: Yol): unknown {
    if (nesneMi(benim) && nesneMi(onlarin) && benim['id'] === onlarin['id']) return this.nesne(nesneMi(temel) ? temel : {}, benim, onlarin, yol);
    if (nesneMi(benim)) {
      const once = nesneMi(temel) && temel['id'] === benim['id'] && nesneMi(temel['items']) ? temel['items'] : {};
      for (const [q, v] of Object.entries(nesneMi(benim['items']) ? benim['items'] : {})) {
        if (!esit(v, once[q])) this.cakisma('kapandi', [{ yol: [...yol, 'items', q], benim: v }]);
      }
    }
    // Bu ekran turu kapattı: ötekinin başlattığı başka tur kalır, aynı tur kapanır (turKapanisiniEsle).
    return nesneMi(benim) || kimlik(onlarin) !== kimlik(temel) ? onlarin : null;
  }

  private liste(temel: readonly unknown[] | null, benim: readonly unknown[], onlarin: readonly unknown[], yol: Yol): unknown {
    const t = temel ?? [];
    if ([...t, ...benim, ...onlarin].every((x) => kimlik(x) !== null) && kimlikliMi(benim) && kimlikliMi(onlarin)) return this.kimlikliListe(t, benim, onlarin, yol);
    // Metin listesi (aylar, yapılan dönemler) kümedir.
    if ([...t, ...benim, ...onlarin].every((x) => typeof x === 'string')) {
      const s = onlarin.filter((x) => benim.includes(x) || !t.includes(x)).concat(benim.filter((x) => !onlarin.includes(x) && !t.includes(x))) as string[];
      const sirali = [...onlarin].sort();
      return esit(sirali, onlarin) ? s.sort() : s;
    }
    const isaretler = [...benim, ...onlarin].every((x) => typeof x === 'boolean');
    if (benim.length === onlarin.length && (t.length === benim.length || (isaretler && temel === null))) {
      return benim.map((x, i) => this.deger(temel === null ? false : t[i], x, onlarin[i], [...yol, `@${String(i)}`]));
    }
    const sonaEkli = (l: readonly unknown[]) => l.length >= t.length && t.every((x, i) => esit(x, l[i]));
    if (sonaEkli(benim) && sonaEkli(onlarin)) {
      const karsi = onlarin.slice(t.length);
      const ek = benim.slice(t.length).filter((x) => {
        const i = karsi.findIndex((y) => esit(x, y));
        if (i >= 0) karsi.splice(i, 1);
        return i < 0;
      });
      return [...onlarin, ...ek];
    }
    return this.yaprak(benim, onlarin, yol);
  }

  private kimlikliListe(temel: readonly unknown[], benim: readonly unknown[], onlarin: readonly unknown[], yol: Yol): unknown[] {
    const T = new Map(temel.map((x) => [kimlik(x), x]));
    const B = new Map(benim.map((x) => [kimlik(x), x]));
    const O = new Map(onlarin.map((x) => [kimlik(x), x]));
    const sonuc: unknown[] = [];
    for (const [k, o] of O) {
      const b = B.get(k);
      const kYol = [...yol, `#${k ?? ''}`];
      if (b !== undefined) sonuc.push(this.deger(T.get(k), b, o, kYol));
      else if (!T.has(k)) sonuc.push(o);
      else if (!esit(o, T.get(k))) { sonuc.push(o); this.cakisma('silinmedi', [{ yol: kYol, benim: undefined }]); }
    }
    // Bu ekranın eklediği satır kendi komşusunun ardına girer; geri alınan silme de eski yerine döner.
    benim.forEach((b, i) => {
      const k = kimlik(b);
      if (O.has(k)) return;
      if (T.has(k)) {
        if (esit(b, T.get(k))) return;
        this.cakisma('kaldi', [{ yol: [...yol, `#${k ?? ''}`], benim: b }]);
      }
      const sonda = benim.slice(i).every((x) => !O.has(kimlik(x)));
      if (sonda && i > 0) { sonuc.push(b); return; }
      const onceki = benim.slice(0, i).reverse().map(kimlik).find((x) => sonuc.some((y) => kimlik(y) === x));
      sonuc.splice(onceki === undefined ? 0 : sonuc.findIndex((y) => kimlik(y) === onceki) + 1, 0, b);
    });
    return sonuc;
  }
}

const PROGRAMLAR: readonly ProgramKodu[] = ['iso9001', 'as9100', 'eydep'];

// Bu ekran turu kapatırken öteki aynı tura cevap kaydetmişse cevap sessizce kaybolmaz: biten tura girer; iptalde tur kalır ve sorulur.
function turKapanisiniEsle(b: Birlestirici, temel: Profil, benim: Profil, onlarin: Profil, sonuc: Profil, gonderilen?: Profil): void {
  for (const p of PROGRAMLAR) {
    const once = temel.pw[p].oz.cur;
    const karsi = onlarin.pw[p].oz.cur;
    const acigim = benim.pw[p].oz.cur;
    if (!once || !karsi || karsi.id !== once.id || acigim?.id === once.id) continue;
    const turu = (x: Profil): OzTuru | undefined => x.pw[p].oz.rounds.find((r) => r.id === once.id);
    const tur = turu(sonuc);
    const bitirdigim = turu(benim);
    if (!bitirdigim && !acigim && !esit(karsi, once) && !esit(karsi, gonderilen?.pw[p].oz.cur)) {
      sonuc.pw[p].oz.cur = kopya(karsi);
      b.cakisma('silinmedi', [{ yol: ['pw', p, 'oz', 'cur'], benim: null }]);
    }
    if (!tur || !bitirdigim) continue;
    // Bitirip yenisini başlattı: açık tur yenisidir, biten tur açık kalmaz.
    if (acigim) {
      sonuc.pw[p].oz.cur = kopya(acigim);
      b.cakismalar.splice(0, b.cakismalar.length, ...b.cakismalar.filter((c) => { const y = c.parcalar[0]?.yol ?? []; return !(acikTurMu(y) && y[1] === p); }));
    }
    for (const [q, c] of Object.entries(karsi.items)) {
      if (esit(c, once.items[q]) || c.v === '') continue;
      const m = bitirdigim.items[q];
      if (m && m.v === c.v && m.n === c.n) continue;
      const degistirdim = m !== undefined && (m.v !== once.items[q]?.v || m.n !== (once.items[q]?.n ?? ''));
      const puanGirer = esit(onlarin.pw[p].ans[q], temel.pw[p].ans[q]);
      if (degistirdim) {
        const parcalar: CakismaParcasi[] = [{ yol: ['pw', p, 'oz', 'rounds', `#${once.id}`, 'items', q], benim: m }];
        if (puanGirer) parcalar.push({ yol: ['pw', p, 'ans', q], benim: m.v });
        b.cakisma('alan', parcalar);
      }
      tur.items[q] = { v: c.v, n: c.n, pv: m?.pv ?? temel.pw[p].ans[q] ?? '' };
      if (puanGirer) sonuc.pw[p].ans[q] = c.v;
      sonuc.pw[p].oz.last[q] = tur.date;
    }
  }
}

function yurutmeleriEsle(b: Birlestirici, temel: Profil, benim: Profil, onlarin: Profil, sonuc: Profil): void {
  sonuc.ic.runs.forEach((r, i) => {
    const bul = (x: Profil): IcYurutme | undefined => x.ic.runs.find((y) => y.id === r.id);
    const [t, a, o] = [bul(temel), bul(benim), bul(onlarin)];
    if (!t || !a || !o || t.done) return;
    // Öteki bitirdi: cevap raporu değiştirmez, gösterilir.
    if (o.done && !a.done && !esit(a.items, t.items)) {
      sonuc.ic.runs[i] = kopya(o);
      b.cakismalar.splice(0, b.cakismalar.length, ...b.cakismalar.filter((c) => c.parcalar[0]?.yol[2] !== `#${r.id}`));
      a.items.forEach((x, k) => { if (!esit(x, t.items[k])) b.cakisma('kapandi', [{ yol: ['ic', 'runs', `#${r.id}`, 'items', `@${String(k)}`], benim: x }]); });
      return;
    }
    if (!a.done) return;
    if (o.done && a.audId !== o.audId) sonuc.audits = sonuc.audits.filter((x) => x.id !== a.audId && x.parent !== a.audId);
    const kayit = sonuc.audits.find((x) => x.id === r.audId);
    if (kayit && !esit(o.items, t.items)) { icSonucYaz(kayit, r); dofSonGunuEsitle(kayit, sonuc); }
  });
}

// Bulgu sayıları listeden türer: iki kişinin bulguları birleşince yeniden sayılır, sayı ayrıca çakışma açmaz.
function bulgulariSay(b: Birlestirici, benim: Profil, onlarin: Profil, sonuc: Profil): void {
  for (const x of [...sonuc.audits]) {
    const bul = (p: Profil) => p.audits.find((y) => y.id === x.id)?.res.items;
    const [a, o] = [bul(benim), bul(onlarin)];
    if (!a || !o || x.res.items.length === 0 || esit(x.res.items, a) || esit(x.res.items, o)) continue;
    for (const l of ['major', 'minor', 'obs'] as const) {
      x.res[l] = x.res.items.filter((i) => i.lvl === l).length;
      const i = b.cakismalar.findIndex((c) => c.anahtar === JSON.stringify(['audits', `#${x.id}`, 'res', l]));
      if (i >= 0) b.cakismalar.splice(i, 1);
    }
    dofSonGunuEsitle(x, sonuc);
  }
}

// Denetime bağlı son gün sahipsiz kalmaz; aynı denetime iki DÖF son günü yazılmaz.
function bagliKayitlar(b: Birlestirici, temel: Profil, benim: Profil, onlarin: Profil, sonuc: Profil): void {
  const bul = (p: Profil, id: string): Denetim | undefined => p.audits.find((x) => x.id === id);
  for (const alt of [...sonuc.audits]) {
    if (!alt.parent || bul(sonuc, alt.parent)) continue;
    const eski = bul(temel, alt.parent);
    if (!eski) continue;
    const bende = bul(benim, alt.parent);
    const ust = bende ?? bul(onlarin, alt.parent);
    if (!ust || esit(alt, bul(temel, alt.id))) { sonuc.audits = sonuc.audits.filter((x) => x !== alt); continue; }
    sonuc.audits.push(kopya(ust));
    b.cakisma(bende ? 'kaldi' : 'silinmedi', [{ yol: ['audits', `#${ust.id}`], benim: bende }]);
  }
  const gorulen = new Set<string>();
  sonuc.audits = sonuc.audits.filter((x) => {
    if (!x.parent || x.sub !== 'ncr') return true;
    const k = `${x.parent} ${x.sub}`;
    if (gorulen.has(k)) return false;
    gorulen.add(k);
    return true;
  });
}

// Simülasyonda puan ve not ayrı haritalardadır; puan çakışırsa kişinin notu başka puanın yanına yazılmaz.
function notuPuanaBagla(b: Birlestirici, temel: Profil, benim: Profil, onlarin: Profil, sonuc: Profil): void {
  for (const c of [...b.cakismalar]) {
    const yol = c.parcalar[0]?.yol ?? [];
    const [pw, p, ans, q] = yol;
    if (c.tur !== 'alan' || pw !== 'pw' || ans !== 'ans' || p === undefined || q === undefined) continue;
    const nYol = [pw, p, 'notes', q];
    const notum = yoldanOku(benim, nYol);
    if (esit(notum, yoldanOku(temel, nYol)) || esit(notum, yoldanOku(onlarin, nYol))) continue;
    const i = b.cakismalar.findIndex((x) => x.anahtar === JSON.stringify(nYol));
    if (i >= 0) b.cakismalar.splice(i, 1);
    yolaYaz(sonuc, nYol, yoldanOku(onlarin, nYol));
    c.parcalar.push({ yol: nYol, benim: notum });
  }
}

export function birlestirProfil(temel: Profil, benim: Profil, onlarin: Profil, gonderilen?: Profil): Birlesim<Profil> {
  const b = new Birlestirici(gonderilen);
  const sonuc = kopya(b.deger(temel, benim, onlarin, []) as Profil);
  turKapanisiniEsle(b, temel, benim, onlarin, sonuc, gonderilen);
  bulgulariSay(b, benim, onlarin, sonuc);
  yurutmeleriEsle(b, temel, benim, onlarin, sonuc);
  bagliKayitlar(b, temel, benim, onlarin, sonuc);
  notuPuanaBagla(b, temel, benim, onlarin, sonuc);
  return { sonuc, cakismalar: b.cakismalar };
}

// Silinen firmaya yazılanlar tek tek gösterilir.
function farklar(temel: unknown, benim: unknown, yol: Yol): CakismaParcasi[] {
  if (esit(temel, benim) || sessizMi(yol) !== null) return [];
  if (nesneMi(temel) && nesneMi(benim) && puanAnahtari(benim) === null) {
    return [...new Set([...Object.keys(temel), ...Object.keys(benim)])].flatMap((k) => farklar(temel[k], benim[k], [...yol, k]));
  }
  if (Array.isArray(temel) && Array.isArray(benim) && [...temel, ...benim].every((x) => kimlik(x) !== null)) {
    return benim.flatMap((x) => farklar(temel.find((y) => kimlik(y) === kimlik(x)), x, [...yol, `#${kimlik(x) ?? ''}`]));
  }
  return [{ yol, benim }];
}

export const depoCakismasi = (pid: string, c: Cakisma): Cakisma => {
  const parcalar = c.parcalar.map((p) => ({ yol: ['data', pid, ...p.yol], benim: p.benim }));
  return { anahtar: JSON.stringify(parcalar[0]?.yol ?? []), tur: c.tur, parcalar };
};

// Profil silmede silme kazanır (yalnız yönetici siler); açık firma her zaman bu ekranınkidir, başkasının seçimi kişiyi başka firmaya geçirmez.
export function birlestirDepo(temel: Depo, benim: Depo, onlarin: Depo, gonderilen?: Depo): Birlesim<Depo> {
  const cakismalar: Cakisma[] = [];
  const data: Record<string, Profil> = {};
  const order: string[] = [];
  for (const id of [...onlarin.order, ...benim.order.filter((x) => !onlarin.order.includes(x))]) {
    const [t, a, o] = [temel.data[id], benim.data[id], onlarin.data[id]];
    if (t && a && !o) cakismalar.push(...farklar(t, a, []).map((f) => depoCakismasi(id, { anahtar: '', tur: 'kapandi', parcalar: [f] })));
    if (t && (!a || !o)) continue;
    order.push(id);
    if (a && o) {
      const r = birlestirProfil(t ?? o, a, o, gonderilen?.data[id]);
      data[id] = r.sonuc;
      cakismalar.push(...r.cakismalar.map((c) => depoCakismasi(id, c)));
    } else data[id] = kopya((a ?? o) as Profil);
  }
  if (order.length === 0) return { sonuc: kopya(onlarin), cakismalar };
  const active = [benim.active, onlarin.active].find((x) => order.includes(x)) ?? order[0] ?? '';
  const sonuc: Depo = { active, order, data, lastBackup: Math.max(benim.lastBackup, onlarin.lastBackup) };
  for (const c of cakismalar) {
    const tur = acikTurKimligi(sonuc, c.parcalar[0]?.yol ?? []);
    if (tur !== undefined && (c.tur === 'alan' || c.tur === 'silinmedi')) c.acikTur = tur;
  }
  return { sonuc, cakismalar };
}

// Kişinin değeri hâlâ yazılabilir mi: kaydı duruyor ve açık tur aynı tur.
export function yazilabilirMi(depo: Depo, c: Cakisma): boolean {
  if (c.tur !== 'alan' && c.tur !== 'silinmedi') return false;
  const yol = c.parcalar[0]?.yol ?? [];
  if (c.acikTur !== undefined && acikTurKimligi(depo, yol) !== c.acikTur) return false;
  return yoldanOku(depo, c.tur === 'silinmedi' ? yol : yol.slice(0, -1)) !== undefined;
}

// Açık tur iptal edilirken öteki o tura cevap yazdı.
export const turIptaliMi = (c: Cakisma): boolean => c.tur === 'silinmedi' && c.acikTur !== undefined;

// Kayıt kişinin değerine kendiliğinden geldiyse gösterilecek bir şey kalmaz.
export const cakismaKapandiMi = (depo: Depo, c: Cakisma): boolean =>
  (c.tur === 'alan' || c.tur === 'silinmedi') && c.parcalar.every((p) => esit(yoldanOku(depo, p.yol), p.benim));

// "Benimkini yaz" ve "Yine de sil": güncel kayda yalnız çakışan yer yazılır; ona bağlı kayıtlar tutarlı kalır.
export function cakismayiYaz(depo: Depo, c: Cakisma): Depo {
  const yeni = kopya(depo);
  if (!yazilabilirMi(yeni, c)) return yeni;
  for (const p of c.parcalar) yolaYaz(yeni, p.yol, p.benim);
  const [, pid, bolum, alt, satir] = c.parcalar[0]?.yol ?? [];
  const profil = yeni.data[pid ?? ''];
  if (!profil) return yeni;
  if (c.tur === 'silinmedi' && bolum === 'audits') profil.audits = profil.audits.filter((x) => `#${x.parent}` !== alt);
  if (bolum === 'ic' && alt === 'runs') {
    const r = profil.ic.runs.find((x) => `#${x.id}` === satir);
    const kayit = r?.done ? profil.audits.find((x) => x.id === r.audId) : undefined;
    if (r && kayit) { icSonucYaz(kayit, r); dofSonGunuEsitle(kayit, profil); }
  }
  return yeni;
}
