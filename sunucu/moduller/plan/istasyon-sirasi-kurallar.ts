import { isle, simdiSaati, type GeriYama, type KomutKisisi, type KomutSonucu } from './atolye-komutlari-kurallar.ts';
import { cikanlarsiz, geriKoy } from './cikarma-kurallar.ts';
import { cozulduYaz, kilitliMi, ORTAK_KILITLI, ortakKilitliMi, sabitlemesiz, SONRADAN_KILITLENDI, type KilitDurumu } from './kilit-sahibi-kurallar.ts';
import { istasyonSiralari, istasyonSirasiYaz } from './planlama-kurallar.ts';

// 4818: istasyonda elle verilen kalıcı sıra (w.istSira: tezgâh -> iş kimlikleri). Komut saat kilitlemez, işin tezgâhtaki yerini ve tezgâhını
// yazar; saatleri motor kurar. İş tek tezgâhın listesindedir. Bırakılan yerin önündeki işler de listeye girer (yerleri kesinleşir),
// arkasındakiler kuralla dizilir.

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const dizi = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const cakisma = (ileti: string): KomutSonucu => ({ hata: { tur: 'cakisma', ileti } });
const dogrulama = (ileti: string, alan: string): KomutSonucu => ({ hata: { tur: 'dogrulama', ileti, alan } });
const OKUNAMADI = 'Çalışma kaydı okunamadı; sayfayı yenileyin.';

const opsOf = (d: Nesne): Nesne => (nesne(d.plan) && nesne(d.plan.ops) ? d.plan.ops : {});
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const bitti = (r: Nesne): boolean => Boolean(r.bitti) || (Boolean(r.done) && Boolean(r.act));

// Emrin rotası: ürünün adımları, emirde yeri değişen adım (siparişin adimYeri'ndeki fark) kendi tezgâhı ve fasonuyla.
export function emirRotasi(D: Nesne, emirId: string): Nesne[] {
  const s = dizi(D.siparisler).find((x): x is Nesne => nesne(x) && String(x.id) === emirId);
  const u = s === undefined ? undefined : dizi(D.urunler).find((x): x is Nesne => nesne(x) && String(x.id) === String(s.urun));
  const yer = nesne(s?.adimYeri) ? s.adimYeri : {};
  return dizi(u?.rota).filter(nesne).map((o) => { const y = yer[String(o.k)]; return nesne(y) ? { ...o, ...y } : o; });
}
// Adım -> öncülleri (bag) ve uygun tezgâhları.
interface RotaAdimi { onculler: string[]; tezgahlar: Set<string> }
function rotaOf(d: Nesne, emirId: string): Map<string, RotaAdimi> {
  return new Map(emirRotasi(nesne(d.D) ? d.D : {}, emirId).map((o) => [`${emirId}.${String(o.k)}`, {
    onculler: dizi(o.bag).flatMap((b) => (Array.isArray(b) ? [`${emirId}.${String(b[0])}`] : [])),
    tezgahlar: new Set(dizi(o.tezgahlar).flatMap((t) => (nesne(t) && t.id !== undefined ? [String(t.id)] : []))),
  }] as const));
}
function atalari(rota: ReadonlyMap<string, RotaAdimi>, id: string): Set<string> {
  const y = new Set<string>(), bak = [id];
  for (let x = bak.pop(); x !== undefined; x = bak.pop()) for (const p of rota.get(x)?.onculler ?? []) if (!y.has(p)) { y.add(p); bak.push(p); }
  return y;
}
const opAdi = (id: string): string => `${id.slice(emirOf(id).length + 1)} adımı`;

// İşin istasyon sırasına alınamama nedeni; alınabiliyorsa null. Saati geçmiş ama başlamamış iş taşınır (yeniden dizilir).
export function sirayaAlinmazNedeni(d: Nesne, isId: string, simdi: number): string | null {
  const ops = opsOf(d), r = ops[isId];
  if (!nesne(r)) return 'İş planda yok; plan değişmiş olabilir, sayfayı yenileyin.';
  const bol = nesne(d.elleBol) ? d.elleBol[isId] : undefined;
  if (isId.includes('~') || nesne(r.pay) || (Array.isArray(bol) && bol.length > 1)) return 'Bölünmüş adım istasyon sırasına girmez; paylarını Gantt\'ta taşıyın.';
  if (r.fas) return 'Fason adım istasyon sırasına girmez.';
  if (bitti(r)) return 'Biten iş taşınmaz.';
  const w = nesne(d.w) ? d.w : {};
  if (nesne(w.durdurulan) && w.durdurulan[isId]) return 'Durdurulan işin kalanı istasyon sırasına girmez; Gantt\'ta taşıyın.';
  const g = nesne(d.gercek) ? d.gercek[isId] : undefined;
  if (r.act || (nesne(g) && g.S != null)) return 'Başlamış iş taşınmaz.';
  if (kilitliMi(d, isId)) return ORTAK_KILITLI;
  const donuk = typeof w.dondurma === 'number' ? w.dondurma : 0;
  if (typeof r.S === 'number' && r.S >= simdi - 1e-9 && r.S < simdi + donuk - 1e-9) return 'İş dondurulmuş bölgede; yeri değişmez.';
  return null;
}

// Tezgâhın taşınabilir işleri görünen sırayla: önce elle sıradakiler listedeki yeriyle, sonra ötekiler plandaki başlangıcıyla.
function gorunenSira(d: Nesne, tezgah: string, siralar: ReadonlyMap<string, readonly string[]>, simdi: number): string[] {
  const ops = opsOf(d), liste = (siralar.get(tezgah) ?? []).filter((id) => sirayaAlinmazNedeni(d, id, simdi) === null);
  const listeli = new Set([...siralar.values()].flat());
  const oteki = Object.entries(ops).flatMap(([id, r]) => (nesne(r) && String(r.m) === tezgah && !listeli.has(id) && sirayaAlinmazNedeni(d, id, simdi) === null ? [[id, Number(r.S)] as const] : []));
  return [...liste, ...oteki.sort((a, b) => a[1] - b[1]).map(([id]) => id)];
}

const tezgahAdi = (d: Nesne, m: string): string => {
  const t = dizi(nesne(d.D) ? d.D.tezgahlar : null).find((x): x is Nesne => nesne(x) && String(x.id) === m);
  return t === undefined ? m : String(t.kod ?? t.ad ?? m);
};
const emirleri = (d: Nesne, idler: readonly string[]): string[] => {
  const ops = opsOf(d);
  return [...new Set(idler.map((id) => { const r = ops[id]; return nesne(r) && typeof r.job === 'string' ? r.job : emirOf(id); }))];
};
function yaz(d: Nesne, yeniSira: ReadonlyMap<string, readonly string[]>, s: { ne: string; ayrinti: string; isler: string[] }, k: KomutKisisi, geriKonacak: readonly string[] = [], cozulen: readonly GeriYama[] = []): KomutSonucu {
  const w = nesne(d.w) ? d.w : {}, geriKonan = geriKoy(d, geriKonacak);
  const yeni = structuredClone(d);
  yeni.w = istasyonSirasiYaz(geriKonan?.w ?? w, yeniSira);
  const geri: GeriYama[] = [w.istSira === undefined ? { yol: ['w'], id: 'istSira' } : { yol: ['w'], id: 'istSira', once: w.istSira }, ...(geriKonan === null ? [] : [geriKonan.geri]), ...cozulen];
  return { deger: isle(d, yeni, { ...s, geri, kilitsiz: true }, k), degisti: true };
}

// oynatma: taslak yeniden oynatılırken iş bu arada başlamış ya da bitmişse komut sessizce etkisizdir; taslağın öteki satırları bozulmaz.
// kilitler (5518): kişi kendi sabitlediği işi sıraya koyunca sabitleme kalkar; canlı planda sabit olan iş sıraya girmez. sira: tezgâhın bırakma sonrası elle sırası, baştan sona; artık geçersiz satırları düşer.
export function istasyonSiraUygula(kayitli: unknown, g: { tezgah: string; isId: string; sira: readonly string[] }, k: KomutKisisi, oynatma = false, kilitler?: KilitDurumu): KomutSonucu {
  if (!nesne(kayitli)) return cakisma(OKUNAMADI);
  const cozulen = ortakKilitliMi(kilitler, g.isId) ? null : sabitlemesiz(kayitli, g.isId, kilitler);
  const r = sirayaKoy(cozulen?.deger ?? kayitli, g, k, cozulen?.geri ?? []);
  if (!('alinmaz' in r)) return 'hata' in r || r.degisti ? r : { deger: kayitli, degisti: false };
  if (!oynatma) return cakisma(r.alinmaz);
  // Sıraya giremeyen işin sabitlemesi yine kalkar: kişi ondan vazgeçti, canlıya sahipsiz kilit gitmez.
  if (cozulen !== null) return { deger: cozulduYaz(kayitli, cozulen, g.isId, k), degisti: true };
  return { deger: kayitli, degisti: false, ...(r.alinmaz === ORTAK_KILITLI ? { uyari: SONRADAN_KILITLENDI } : {}) };
}
function sirayaKoy(kayitli: Nesne, g: { tezgah: string; isId: string; sira: readonly string[] }, k: KomutKisisi, cozulen: readonly GeriYama[]): KomutSonucu | { alinmaz: string } {
  // 5388: çıkarılmış emrin eski yeri sırayı tutmaz; taşınan işin kendi emri bu komutla geri konur.
  const geriKonan = geriKoy(kayitli, [emirOf(g.isId)]), deger = geriKonan === null ? cikanlarsiz(kayitli) : cikanlarsiz({ ...kayitli, w: geriKonan.w });
  if (!nesne(deger.plan)) return cakisma('Henüz plan yok; önce planı kurun.');
  if (!dizi(nesne(deger.D) ? deger.D.tezgahlar : null).some((t) => nesne(t) && String(t.id) === g.tezgah)) return dogrulama('Tezgâh çalışmada yok.', 'tezgah');
  if (!g.sira.includes(g.isId)) return dogrulama('Taşınan iş sırada yok.', 'sira');
  const simdi = simdiSaati(deger, k.t);
  if (simdi === null) return cakisma('Çalışmada başlangıç günü yok; sayfada planı kurup kaydedin.');
  const neden = sirayaAlinmazNedeni(deger, g.isId, simdi);
  if (neden !== null) return { alinmaz: neden };
  const rotalar = new Map<string, Map<string, RotaAdimi>>();
  const rota = (id: string): Map<string, RotaAdimi> => { const e = emirOf(id); let r = rotalar.get(e); if (r === undefined) { r = rotaOf(deger, e); rotalar.set(e, r); } return r; };
  const uygun = (id: string): boolean => rota(id).get(id)?.tezgahlar.has(g.tezgah) ?? false;
  if (!uygun(g.isId)) return dogrulama(`${tezgahAdi(deger, g.tezgah)} bu adıma uygun değil.`, 'tezgah');

  const eski = istasyonSiralari(deger.w);
  const eskiListe = new Set(eski.get(g.tezgah) ?? []);
  const gorunen = gorunenSira(deger, g.tezgah, eski, simdi), gorunenler = new Set(gorunen);
  const ops = opsOf(deger);
  // Listede duran iş kilitlense de (Gantt'ta taşıma) yerini korur; biten, başlayan, plandan kalkan ve tezgâha uymayan düşer.
  const kalir = (id: string): boolean => { const r = ops[id]; return id === g.isId || ((gorunenler.has(id) || (eskiListe.has(id) && nesne(r) && !bitti(r) && !r.act)) && uygun(id)); };
  const liste = [...new Set(g.sira)].filter(kalir);
  const listede = new Set(liste), yeniGorunen = [...liste, ...gorunen.filter((id) => !listede.has(id))];
  if (geriKonan === null && cozulen.length === 0 && gorunenler.has(g.isId) && yeniGorunen.length === gorunen.length && yeniGorunen.every((id, i) => id === gorunen[i])) return { deger: kayitli, degisti: false };

  const onde = new Map<string, string[]>();
  for (const id of yeniGorunen) onde.set(emirOf(id), [...(onde.get(emirOf(id)) ?? []), id]);
  // Listede olmayan iş kuralla, öncülünün ardına dizilir; ters sıra yalnız listedekiler arasında ya da taşınan iş geçilirse vardır.
  for (const l of onde.values()) for (const [i, id] of l.entries()) {
    const ata = l.length > 1 && listede.has(id) ? atalari(rota(id), id) : null;
    const ters = ata === null ? undefined : l.slice(i + 1).find((x) => ata.has(x) && (listede.has(x) || id === g.isId));
    if (ters !== undefined) return cakisma(`${emirOf(id)} emrinin ${opAdi(id)}, ${opAdi(ters)} bitmeden başlayamaz; sıra rotayı geçemez.`);
  }

  const a = gorunen.indexOf(g.isId), b = yeniGorunen.indexOf(g.isId);
  const isler = emirleri(deger, [g.isId, ...yeniGorunen.slice(a < 0 ? b : Math.min(a, b), a < 0 ? undefined : Math.max(a, b) + 1)]);
  const yeniSira = new Map([...eski].map(([m, l]) => [m, l.filter((id) => id !== g.isId)] as const));
  yeniSira.set(g.tezgah, liste);
  const r = ops[g.isId], once = nesne(r) ? String(r.m) : g.tezgah;
  const ayrinti = `${g.isId}: ${once === g.tezgah ? '' : `${tezgahAdi(deger, once)} tezgâhından `}${tezgahAdi(deger, g.tezgah)} tezgâhında ${String(b + 1)}. sıraya`;
  return yaz(kayitli, yeniSira, { ne: 'İstasyon sırası değişti', ayrinti, isler }, k, [emirOf(g.isId)], cozulen);
}

export function istasyonSiraKaldirUygula(deger: unknown, g: { tezgahlar: readonly string[] }, k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return cakisma(OKUNAMADI);
  const eski = istasyonSiralari(deger.w), kalkan = [...new Set(g.tezgahlar)].filter((m) => (eski.get(m) ?? []).length > 0);
  if (kalkan.length === 0) return { deger, degisti: false };
  const ops = opsOf(deger), idler = kalkan.flatMap((m) => eski.get(m) ?? []).filter((id) => nesne(ops[id]));
  const yeniSira = new Map([...eski].filter(([m]) => !kalkan.includes(m)));
  return yaz(deger, yeniSira, { ne: 'İstasyon sırası kaldırıldı', ayrinti: kalkan.map((m) => tezgahAdi(deger, m)).join(', '), isler: emirleri(deger, idler) }, k);
}
