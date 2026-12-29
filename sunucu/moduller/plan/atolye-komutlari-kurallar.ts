import type { AtolyeOlayi, EkMesaiEkleGovdesi, IsleriKaydirGovdesi, IsTasiGovdesi, PlanaAlGovdesi } from '#paylasilan/sozlesme/planlama-atolye.ts';
import { donemSecici, duzenleri, gununDuzeni, tezgahDuzeni } from '#paylasilan/vardiya-donemi.ts';
import { cikanlarsiz, geriKoy } from './cikarma-kurallar.ts';
import { istasyonSirasindanDus, planSaati } from './planlama-kurallar.ts';
import type { PlanaAlSonucu } from './plana-al-kurallar.ts';
import type { TasimaSatiri, TasimaSonucu, YeniYer } from './tasima-kurallar.ts';

// Atölye komutlarının saf kuralı (1982 a): kayıtlı çalışmaya tek bir değişiklik uygulanır. Değişiklik sayfanın kendi yazmasıyla aynı izi
// bırakır (istemci kayit.ts degistir): veri sürümü artar (plan bayatlar), plan varken bekleyen değişiklik satırı ve geri dönüş farkı yazılır,
// değişiklik izine satır düşer. Böylece atölye değişikliği bekleyen listesinde görür, uygular ya da reddeder.

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const dizi = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const esit = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const kopya = <T>(x: T): T => structuredClone(x);

// Sayfanın değişiklik izi sınırı (istemci kayit.ts IZ_SINIRI).
export const IZ_SINIRI = 400;

// kilitYetkisi (3669, Risk 3661 N1): kişi plan.kilitle taşır; kilidi kaldıran komut (elle bölme) onsuz yazılmaz. Verilmezse yok sayılır.
export interface KomutKisisi { kim: string; sayfa: string; t: number; kilitYetkisi?: boolean }
export type KomutHatasi = { tur: 'dogrulama'; ileti: string; alan: string } | { tur: 'cakisma'; ileti: string } | { tur: 'yetki'; ileti: string };
// uyari: komut uygulandı ama bir bölümü yapılmadı; nedeni kişiye söylenir.
export type KomutSonucu = { deger: Nesne; degisti: boolean; uyari?: string } | { hata: KomutHatasi };

export interface GeriYama { yol: string[]; id?: string; once?: unknown }
// kilitsiz (3600): satırın emirlerinde dizme elle ve geçici kilitleri tutmaz (motor planUygula).
// kayan (5324 a): taşımanın kaydırdığı başka emirlerin işleri ve yeni yerleri. Kilit yazılmaz; dizme sırayı bu yerlerden alır (motor planUygula),
// satır geri alınınca ya da dizilince kendiliğinden kalkar.
type Kayan = Record<string, { m: string; S: number }>;
interface Bekleyen { id: string; ne: string; ayrinti: string; kim: string; t: number; isler: string[]; geri: GeriYama[] | null; kilitsiz?: true; kayan?: Kayan }

const ESKI_DEGISIKLIK = 'eski';
const bekleyenMi = (x: unknown): x is Bekleyen =>
  nesne(x) && typeof x.id === 'string' && typeof x.ne === 'string' && typeof x.t === 'number' && Array.isArray(x.isler) && (x.geri === null || Array.isArray(x.geri));

const dogrulama = (ileti: string, alan: string): KomutSonucu => ({ hata: { tur: 'dogrulama', ileti, alan } });
const cakisma = (ileti: string): KomutSonucu => ({ hata: { tur: 'cakisma', ileti } });

// 2506 a: şimdi her yerde gerçek saattir: komutun anı planın ekseninde (D.meta.baslangic, tesis günü 00:00'dan saat). Kayıttaki
// `simdi` ve 07:00 varsayımı kullanılmaz (B-2500-3: arıza geçmişe yazılıyordu). Ekseni olmayan çalışmada şimdi bilinmez (null).
export function simdiSaati(c: Nesne, an: number): number | null {
  const meta = veriOf(c).meta;
  const b = nesne(meta) ? meta.baslangic : undefined;
  return typeof b === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b) ? planSaati(b, an) : null;
}
const isinEmri = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const EKSENSIZ = 'Çalışmada başlangıç günü yok; sayfada planı kurup kaydedin.';

const planOf = (c: Nesne): Nesne | null => (nesne(c.plan) ? c.plan : null);
const veriOf = (c: Nesne): Nesne => (nesne(c.D) ? c.D : {});
const kimligiVar = (l: unknown, alan: 'id' | 'kod', deger: string): boolean => dizi(l).some((x) => nesne(x) && String(x[alan]) === deger);

// Değişikliği çalışmanın yeni hâline işler: plan varken bekleyen satırı (plan bu özellikten önce bayatladıysa önce eski satır, 787 a),
// veri sürümü ve iz. `yeni` önceden kopyalanmış ve değiştirilmiştir.
export function isle(once: Nesne, yeni: Nesne, s: { ne: string; ayrinti: string; isler: string[]; geri: GeriYama[]; kilitsiz?: true; kayan?: Kayan }, k: KomutKisisi): Nesne {
  const dataVer = typeof once.dataVer === 'number' ? once.dataVer : 0;
  const plan = planOf(once);
  if (plan !== null) {
    const l = dizi(once.bekleyen).filter(bekleyenMi);
    if (l.length === 0 && plan.dataVer !== dataVer) {
      l.push({ id: ESKI_DEGISIKLIK, ne: 'Kaydı olmayan önceki değişiklikler', ayrinti: 'Ayrıntısı tutulmadı; yalnız uygulanabilir.', kim: '',
        t: typeof plan.zaman === 'number' ? plan.zaman : 0, isler: ['*'], geri: null });
    }
    l.push({ id: `${String(k.t)}-${String(dataVer)}`, ne: s.ne, ayrinti: s.ayrinti, kim: k.kim, t: k.t, isler: s.isler, geri: s.geri, ...(s.kilitsiz ? { kilitsiz: true as const } : {}), ...(s.kayan && Object.keys(s.kayan).length > 0 ? { kayan: s.kayan } : {}) });
    yeni.bekleyen = l;
  }
  yeni.dataVer = dataVer + 1;
  yeni.iz = [{ t: k.t, kim: k.kim, rol: '', sayfa: k.sayfa, ne: s.ne, ayrinti: s.ayrinti }, ...dizi(once.iz)].slice(0, IZ_SINIRI);
  return yeni;
}

// Süren iş (gerçekleşeni var, bitmemiş): taşınınca durdurulmuş sayılır, kalan adedi yeni yerine dizilir (3414-6 a; 2790 1/3 a bu kadarla
// değişti). Kalan adet sunucunun sayımından: adım adedi eksi sağlam; sayım bilinmiyorsa null (adedin tamamı taşınır).
export const surenIs = (r: Nesne): boolean => Boolean(r.act) && !r.done;
export function surenKalani(deger: Nesne, isId: string): { yapilan: number; kalan: number } | null {
  const a = nesne(deger.gercek) ? deger.gercek[isId] : null;
  if (!nesne(a) || typeof a.A !== 'number' || typeof a.n !== 'number' || !Number.isFinite(a.A) || !Number.isFinite(a.n)) return null;
  return { yapilan: Math.max(0, a.n), kalan: Math.max(0, a.A - a.n) };
}

// Taşınabilirlik: biten ve fason iş taşınmaz; geçmişe konan kilidi motor yok sayardı, burada reddedilir. Geçerse çalışma ve
// planın ekseninde şimdi döner. Önizleme de aynı denetimden geçer. Motor, planlanan saati geçmiş ama gerçekleşme kaydı olmayan işi de
// done sayar (act yok); o iş bitmemiştir, yeniden yerleştirilebilmelidir.
export function tasimaDenetimi(deger: unknown, g: Omit<IsTasiGovdesi, 'calismaSurumu'>, an: number): { hata: KomutHatasi } | { deger: Nesne; simdi: number } {
  const h = (r: KomutSonucu): { hata: KomutHatasi } => r as { hata: KomutHatasi };
  if (!nesne(deger)) return h(cakisma('Çalışma kaydı okunamadı; sayfayı yenileyin.'));
  const plan = planOf(deger);
  const ops = plan !== null && nesne(plan.ops) ? plan.ops : null;
  if (ops === null) return h(cakisma('Çalışmada plan yok; önce planı kurun.'));
  const r = ops[g.isId];
  // 3488 a: planda yeri olmayan (yerleşmeyen) adım da elle yerleştirilir: kilit onu verilen yere koyar. Adımın emirde olduğunu taşıma hesabı
  // motorun derlemesinden denetler.
  const yerlesmeyen = !nesne(r) && Array.isArray(plan?.fail) && plan.fail.includes(g.isId);
  if (yerlesmeyen) return tezgahVeSaat(deger, g, an, h);
  if (!nesne(r)) return h(cakisma('İş planda bulunamadı; plan değişmiş olabilir, sayfayı yenileyin.'));
  if (r.bitti) return h(cakisma('Biten iş taşınamaz.'));
  if (r.act && r.done) return h(cakisma('Biten iş taşınamaz.'));
  if (surenIs(r) && surenKalani(deger, g.isId)?.kalan === 0) return h(cakisma('Bu işin bütün adedi yapılmış; taşınacak kalan adet yok. İş terminalde bitirilince plandan düşer.'));
  if (r.fas) return h(cakisma('Fason iş tezgâha taşınamaz.'));
  return tezgahVeSaat(deger, g, an, h);
}
function tezgahVeSaat(deger: Nesne, g: Omit<IsTasiGovdesi, 'calismaSurumu'>, an: number, h: (r: KomutSonucu) => { hata: KomutHatasi }): { hata: KomutHatasi } | { deger: Nesne; simdi: number } {
  if (!kimligiVar(veriOf(deger).tezgahlar, 'id', g.tezgah)) return h(dogrulama('Tezgâh çalışmada yok.', 'tezgah'));
  const simdi = simdiSaati(deger, an);
  if (simdi === null) return h(cakisma(EKSENSIZ));
  if (g.baslangic < simdi - 1e-9) return h(dogrulama('İş geçmiş bir saate taşınamaz.', 'baslangic'));
  return { deger, simdi };
}

// 2790 a, 2794: taşınan iş verilen tezgâhta kilitlenir; aynı emrin adımları rotadaki bağ türüne göre itilir ya da geri çekilir ve onlar da
// yeni yerlerinde kilitlenir (motor kilitYeri: {m, S}). Kayan başka emirler kilitlenmez, yerleri bekleyen satırında durur (5324 a). Hepsi tek değişikliktir: bekleyen satırı, iz ve geri alma birlikte; itme geçersizse
// (başlamış adım, ufuk) hiçbiri yazılmaz. Hesap motorun takvimiyle dışarıda yapılır (tasima.ts), kural saf kalır. Taşınan iş sürüyorsa
// w.durdurulan'a da yazılır (3414-6 a): motor gerçekleşen yerini sabitlemez, kalan adedi kilitlendiği yere dizer; Geri al ikisini birlikte alır.
// kayitli (5527): itme önceden hesaplanmış sonucu verir. Denetim o an yapılmıştır; iş sonradan başladı ya da saati geçti diye yinelenmez.
export function isTasi(deger: unknown, g: Omit<IsTasiGovdesi, 'calismaSurumu'>, k: KomutKisisi, itme: (d: Nesne, simdi: number, g: Omit<IsTasiGovdesi, 'calismaSurumu'>) => TasimaSonucu, kayitli?: { durdur: boolean }): KomutSonucu & { ileti?: string | null } {
  // 5388: çıkarılmış emrin adımı yerleşmeyen adım gibi taşınır; taşıma emri geri koyar, hesap bunu görür.
  const h = nesne(deger) ? cikanlarsiz(deger) : deger;
  const d = kayitli !== undefined && nesne(h) && nesne(planOf(h)?.ops) ? { deger: h, simdi: 0 } : tasimaDenetimi(h, g, k.t);
  if ('hata' in d) return d;
  const geriKonan = geriKoy(d.deger, [isinEmri(g.isId)]);
  const sonuc = itme(geriKonan === null ? d.deger : { ...d.deger, w: geriKonan.w }, d.simdi, g);
  if (!sonuc.gecerli) return dogrulama(sonuc.ileti, 'baslangic');
  const locks = nesne(d.deger.locks) ? d.deger.locks : {};
  const yerleri = (l: TasimaSatiri[]): Kayan => Object.fromEntries(l.map((x) => [x.isId, { m: x.tezgah, S: x.S }]));
  const yeniKilit = yerleri(sonuc.isler.filter((x) => x.tur !== 'kayan')), kayan = yerleri(sonuc.isler.filter((x) => x.tur === 'kayan'));
  const degisen = Object.keys(yeniKilit).filter((id) => !esit(locks[id], yeniKilit[id]));
  if (degisen.length === 0 && !sonuc.bolme && geriKonan === null && Object.keys(kayan).length === 0) return { deger: deger as Nesne, degisti: false, ileti: sonuc.ileti };
  const yeni = kopya(deger as Nesne);
  yeni.locks = { ...locks, ...yeniKilit };
  if (geriKonan !== null) yeni.w = geriKonan.w;
  const r = (planOf(d.deger)!.ops as Nesne)[g.isId];
  const eskiBol = nesne(d.deger.elleBol) ? d.deger.elleBol : {};
  if (sonuc.bolme) yeni.elleBol = { ...eskiBol, [sonuc.bolme.adim]: sonuc.bolme.kayit };
  // 3488 a: yerleşmeyen adımın planda satırı yoktur.
  const durdur = kayitli?.durdur ?? (nesne(r) && surenIs(r));
  const ne = !nesne(r) ? 'Yerleşmeyen adım elle yerleştirildi' : durdur ? 'Süren iş durduruldu, kalanı taşındı' : String(r.m) === g.tezgah ? 'İş saati kaydırıldı' : 'İş başka tezgâha taşındı';
  const geri: GeriYama[] = degisen.map((id) => (locks[id] === undefined ? { yol: ['locks'], id } : { yol: ['locks'], id, once: locks[id] }));
  if (sonuc.bolme) geri.push(eskiBol[sonuc.bolme.adim] === undefined ? { yol: ['elleBol'], id: sonuc.bolme.adim } : { yol: ['elleBol'], id: sonuc.bolme.adim, once: eskiBol[sonuc.bolme.adim] });
  if (geriKonan !== null) geri.push(geriKonan.geri);
  if (durdur) {
    const w = nesne(yeni.w) ? yeni.w : {};
    yeni.w = { ...w, durdurulan: { ...(nesne(w.durdurulan) ? w.durdurulan : {}), [g.isId]: 1 } };
    geri.push(w.durdurulan === undefined ? { yol: ['w'], id: 'durdurulan' } : { yol: ['w'], id: 'durdurulan', once: w.durdurulan });
  }
  // 4818: başka tezgâha geçen iş eski tezgâhın elle sırasından çıkar; aynı tezgâhta kilitlenen iş listede kalır.
  const w1 = nesne(yeni.w) ? yeni.w : {}, dusuk = istasyonSirasindanDus(w1, new Map(sonuc.isler.map((x) => [x.isId, x.tezgah])));
  if (dusuk !== null) { yeni.w = dusuk; geri.push({ yol: ['w'], id: 'istSira', once: w1.istSira }); }
  const ops = planOf(d.deger)!.ops as Nesne;
  const emirler = [...new Set([g.isId, ...degisen, ...Object.keys(kayan)].map((id) => (nesne(ops[id]) ? ops[id].job : id.lastIndexOf('.') > 0 ? id.slice(0, id.lastIndexOf('.')) : null)))];
  const isler = emirler.every((j): j is string => typeof j === 'string') ? emirler : ['*'];
  const ayrinti = `${g.isId} → ${g.tezgah}${sonuc.ileti === null ? '' : `; ${sonuc.ileti}`}`;
  return { deger: isle(deger as Nesne, yeni, { ne, ayrinti, isler, geri, kayan }, k), degisti: true, ileti: sonuc.ileti };
}

// 4836: birden çok işin tek değişiklikte taşınması. Adımlar en geç başlayandan başlayarak isTasi'den geçer: kaydırma ileriye doğrudur, önce
// öndeki taşınsa arkadakinin boşaltacağı yere çarpar ve gereğinden geçe otururdu. Plan yeniden dizilmediği için yazılan yerler hesap
// kopyasının planına işlenir, sonraki adım öncekilerin yeni yerini görür. Bu komutta yeri değişmiş adım (öncekinin ittiği) istenen saatten
// ilerideyse orada kalır: geri çekmek öncülünün önüne koyardı. Bir adım reddedilirse hiçbiri yazılmaz. Bekleyen satırı, iz ve veri sürümü
// artışı tektir; birden çok artışı sayfa dışarıdan gelen veri sayardı (istemci kayit.ts).
type Tasima = Omit<IsTasiGovdesi, 'calismaSurumu'>;
type Itme = (d: Nesne, simdi: number, g: Tasima) => TasimaSonucu;
const KAYDIRMA_ALANLARI = ['locks', 'elleBol'] as const;
export function isleriKaydir(deger: unknown, adimlar: IsleriKaydirGovdesi['adimlar'], k: KomutKisisi, itme: Itme): KomutSonucu & { ileti?: string | null; reddedilen?: string } {
  if (adimlar.length === 1) return isTasi(deger, adimlar[0]!, k, itme);
  if (!nesne(deger)) return cakisma('Çalışma kaydı okunamadı; sayfayı yenileyin.');
  let hesap = deger;
  const yeniYer = new Map<string, YeniYer>();
  const iletiler: string[] = [], ayrintilar: string[] = [];
  const isler = new Set<string>();
  let kayan: Kayan = {};
  for (const a of [...adimlar].sort((x, y) => y.baslangic - x.baslangic)) {
    const itilmis = yeniYer.get(a.isId);
    const g = itilmis !== undefined && itilmis.tezgah === a.tezgah ? { ...a, baslangic: Math.max(a.baslangic, itilmis.S) } : a;
    let yerler: YeniYer[] = [];
    const r = isTasi(hesap, g, k, (d, simdi, x) => { const s = itme(d, simdi, x); yerler = s.gecerli ? s.yerler ?? [] : []; return s; });
    // Neden tek başına hangi adım olduğunu söylemez; adı (emir ve OP) çağıran yazar.
    if ('hata' in r) return { ...r, reddedilen: a.isId };
    if (!r.degisti) continue;
    const satir = dizi(r.deger.bekleyen).filter(bekleyenMi).at(-1);
    if (satir !== undefined) { ayrintilar.push(satir.ayrinti); for (const j of satir.isler) isler.add(j); kayan = { ...kayan, ...satir.kayan }; }
    if (r.ileti != null && !iletiler.includes(r.ileti)) iletiler.push(r.ileti);
    for (const y of yerler) yeniYer.set(y.isId, y);
    hesap = yerleriIsle(r.deger, yerler);
  }
  const ileti = iletiler.length > 0 ? iletiler.join(' ') : null;
  const geri: GeriYama[] = [];
  const yeni = kopya(deger);
  const alanFarki = (yol: string, once: unknown, sonra: unknown): boolean => {
    const o = nesne(once) ? once : {}, y = nesne(sonra) ? sonra : {};
    const degisen = [...new Set([...Object.keys(o), ...Object.keys(y)])].filter((id) => !esit(o[id], y[id]));
    for (const id of degisen) geri.push(o[id] === undefined ? { yol: [yol], id } : { yol: [yol], id, once: o[id] });
    return degisen.length > 0;
  };
  for (const alan of KAYDIRMA_ALANLARI) if (alanFarki(alan, deger[alan], hesap[alan])) yeni[alan] = kopya(hesap[alan]);
  // Taşıma w'de durdurulan'ı (süren iş) ve istSira'yı (4818) yazar; son sıra düşünce istSira alanı kalkar, o da farktır.
  if (alanFarki('w', deger.w, hesap.w)) yeni.w = kopya(hesap.w);
  // Kaydıktan sonra kendisi de taşınan adım kilitlidir.
  const kilitli = nesne(yeni.locks) ? yeni.locks : {};
  kayan = Object.fromEntries(Object.entries(kayan).filter(([id]) => kilitli[id] === undefined));
  if (geri.length === 0 && Object.keys(kayan).length === 0) return { deger, degisti: false, ileti };
  return { deger: isle(deger, yeni, { ne: 'Kilitli adımlar kaydırıldı', ayrinti: ayrintilar.join(' | '), isler: isler.has('*') ? ['*'] : [...isler], geri, kayan }, k), degisti: true, ileti };
}
// Hesap kopyasının planı: yeri değişen iş (itilen fason adım da) yeni tezgâh ve saatlerinde durur.
function yerleriIsle(c: Nesne, yerler: readonly YeniYer[]): Nesne {
  const plan = planOf(c)!;
  const ops = { ...(plan.ops as Nesne) };
  for (const y of yerler) {
    const r = ops[y.isId];
    if (nesne(r)) ops[y.isId] = { ...r, m: y.tezgah, S: y.S, C: y.C, lot1: y.lot1 };
  }
  return { ...c, plan: { ...plan, ops } };
}

// Plana alınabilirlik (3151): emir çalışmada olmalı, iptal ya da havuzda olmamalı ve planda hiçbir adımı bulunmamalı (planda olan emir
// tahtadan taşınır; yarım planlı emrin eksik adımını yeniden planlama yerleştirir). Geçerse çalışma ve planın ekseninde şimdi döner. Önizleme de aynı denetimden geçer.
type PlanaAl = Omit<PlanaAlGovdesi, 'calismaSurumu'>;
export function planaAlDenetimi(deger: unknown, g: PlanaAl, an: number): { hata: KomutHatasi } | { deger: Nesne; simdi: number } {
  const h = (r: KomutSonucu): { hata: KomutHatasi } => r as { hata: KomutHatasi };
  if (!nesne(deger)) return h(cakisma('Çalışma kaydı okunamadı; sayfayı yenileyin.'));
  const plan = planOf(deger);
  const ops = plan !== null && nesne(plan.ops) ? plan.ops : null;
  if (ops === null) return h(cakisma('Çalışmada plan yok; önce planı kurun.'));
  const D = veriOf(deger);
  const s = dizi(D.siparisler).find((x) => nesne(x) && String(x.id) === g.emirId);
  if (!nesne(s)) return h(dogrulama('Emir çalışmada yok.', 'emirId'));
  if (s.iptal === true || s.havuz === true) return h(cakisma('Emir plan dışında (iptal ya da havuzda); plana alınamaz.'));
  if (Object.values(ops).some((r) => nesne(r) && String(r.job) === g.emirId)) return h(cakisma('Emrin planda adımı var; plana alınamaz. Eksik adımı varsa "Planla" ya da "Eksik adımları planla" yerleştirir; planda olanın yeri tahtadan değişir.'));
  if (!kimligiVar(D.tezgahlar, 'id', g.tezgah)) return h(dogrulama('Tezgâh çalışmada yok.', 'tezgah'));
  const simdi = simdiSaati(deger, an);
  if (simdi === null) return h(cakisma(EKSENSIZ));
  if (g.baslangic < simdi - 1e-9) return h(dogrulama('Emir geçmiş bir saate alınamaz.', 'baslangic'));
  return { deger, simdi };
}

// İlk adım ve kullanıcının seçtiği adımlar kilitlenir (motor kilitYeri: {m, S}); emrin öteki adımlarını plan yeniden dizilirken motor
// yerleştirir. Kaç kilit yazılırsa yazılsın tek değişikliktir: bekleyen satırı, iz ve geri alma (kilitler kalkar, emir yine plansız olur).
// kayitli: isTasi'deki gibi; hesap önceden bulunmuş yerleri verir, denetim yinelenmez.
export function planaAl(deger: unknown, g: PlanaAl, k: KomutKisisi, hesap: (d: Nesne, simdi: number, g: PlanaAl) => PlanaAlSonucu, kayitli = false): KomutSonucu & { ileti?: string | null } {
  const h = nesne(deger) ? cikanlarsiz(deger) : deger;
  const d = kayitli && nesne(h) ? { deger: h, simdi: 0 } : planaAlDenetimi(h, g, k.t);
  if ('hata' in d) return d;
  const geriKonan = geriKoy(d.deger, [g.emirId]);
  const sonuc = hesap(geriKonan === null ? d.deger : { ...d.deger, w: geriKonan.w }, d.simdi, g);
  if (!sonuc.gecerli) return dogrulama(sonuc.ileti, sonuc.alan);
  const kilitlenen = sonuc.kilit.flatMap((id) => sonuc.isler.find((i) => i.isId === id) ?? []);
  if (kilitlenen.length === 0 || kilitlenen.length !== sonuc.kilit.length) return cakisma('Emrin yeri hesaplanamadı; sayfayı yenileyin.');
  const locks = nesne(d.deger.locks) ? d.deger.locks : {};
  const kilitler = Object.fromEntries(kilitlenen.map((i) => [i.isId, { m: i.tezgah, S: i.S }]));
  if (geriKonan === null && kilitlenen.every((i) => esit(locks[i.isId], kilitler[i.isId]))) return { deger: deger as Nesne, degisti: false, ileti: sonuc.ileti };
  const yeni = kopya(deger as Nesne);
  yeni.locks = { ...locks, ...kilitler };
  const geri: GeriYama[] = kilitlenen.map((i) => (locks[i.isId] === undefined ? { yol: ['locks'], id: i.isId } : { yol: ['locks'], id: i.isId, once: locks[i.isId] }));
  if (geriKonan !== null) { yeni.w = geriKonan.w; geri.push(geriKonan.geri); }
  const ayrinti = `${g.emirId} → ${kilitlenen.map((i) => i.tezgah).join(', ')}${sonuc.ileti === null ? '' : `; ${sonuc.ileti}`}`;
  return { deger: isle(deger as Nesne, yeni, { ne: 'Emir plana alındı', ayrinti, isler: [g.emirId], geri }, k), degisti: true, ileti: sonuc.ileti };
}

const OLAY_ADI: Record<AtolyeOlayi['tip'], string> = {
  ariza: 'Arıza olayı eklendi', acil: 'Acil sipariş olayı eklendi', malzeme: 'Malzeme gecikmesi olayı eklendi',
  eksik: 'Personel eksikliği olayı eklendi', fason: 'Fason gecikmesi olayı eklendi',
};

// Olayın gösterdiği kayıt çalışmada olmalıdır; yoksa motor olayı sessizce boşa uygulardı.
function olayDenetimi(D: Nesne, o: AtolyeOlayi, simdi: number): KomutSonucu | null {
  switch (o.tip) {
    case 'ariza':
      if (!kimligiVar(D.tezgahlar, 'id', o.m)) return dogrulama('Tezgâh çalışmada yok.', 'olay.m');
      if (o.bas + o.saat < simdi) return dogrulama('Arıza geçmişte bitiyor; planı etkilemez.', 'olay.bas');
      return null;
    // 5528: eski rotalı emrin kaydı (asil) ürün değildir; yeni iş ürünün yürürlükteki rotasıyla açılır.
    case 'acil': return dizi(D.urunler).some((u) => nesne(u) && String(u.id) === o.urun && u.asil === undefined) ? null : dogrulama('Ürün çalışmada yok.', 'olay.urun');
    case 'malzeme': return kimligiVar(D.malzemeler, 'kod', o.kod) ? null : dogrulama('Malzeme çalışmada yok.', 'olay.kod');
    case 'eksik': {
      if (!duzenleri(D).some((y) => kimligiVar(y.vardiyalar, 'id', o.vardiya))) return dogrulama('Vardiya çalışmada yok.', 'olay.vardiya');
      const gruplar = new Set(dizi(D.tezgahlar).flatMap((m) => (nesne(m) && typeof m.grup === 'string' ? [m.grup] : [])));
      return o.grup === 'ayar' || gruplar.has(o.grup) ? null : dogrulama('Tezgâh grubu çalışmada yok.', 'olay.grup');
    }
    case 'fason': return kimligiVar(D.fasoncular, 'id', o.f) ? null : dogrulama('Fasoncu çalışmada yok.', 'olay.f');
  }
}

// Planda o tezgâhta işi olan siparişler (istemci etkilenenIsler'in duruş ve ek mesai kuralı).
function tezgahtakiIsler(deger: Nesne, m: string): string[] {
  const plan = planOf(deger);
  const ops = plan !== null && nesne(plan.ops) ? Object.values(plan.ops) : [];
  return [...new Set(ops.flatMap((r) => (nesne(r) && String(r.m) === m && typeof r.job === 'string' ? [r.job] : [])))].sort();
}
// Duruşun bekleyen satırı (3539): o tezgâhta işi olan siparişler. Tezgâhta iş yoksa '*': boş satır taslakta dizmeyi atlatır, plan bayat kalırdı.
// Motor bu satırla plana göre süren adımı şimdiye dizmez (degerlendir.js acikIstek).
export function durusunIsleri(deger: Nesne, m: string): string[] {
  const l = tezgahtakiIsler(deger, m);
  return l.length > 0 ? l : ['*'];
}

// Olay çalışmanın olay listesine eklenir; motor planı kurarken uygular (girdi.betik stKur). Arızanın bekleyen satırı yalnız o tezgâhta işi
// olan siparişleri işaretler: öteki tezgâhların işleri uygulamada yerinde kalır. Öteki olayların etkisi tek tezgâha inmez, satır '*' yazar.
export function olayEkle(deger: unknown, olay: AtolyeOlayi, k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return cakisma('Çalışma kaydı okunamadı; sayfayı yenileyin.');
  const simdi = simdiSaati(deger, k.t);
  if (simdi === null) return cakisma(EKSENSIZ);
  const h = olayDenetimi(veriOf(deger), olay, simdi);
  if (h !== null) return h;
  const olaylar = dizi(deger.olaylar);
  const yeni = kopya(deger);
  yeni.olaylar = [...olaylar, olay];
  const isler = olay.tip === 'ariza' ? durusunIsleri(deger, olay.m) : ['*'];
  return { deger: isle(deger, yeni, { ne: OLAY_ADI[olay.tip], ayrinti: olay.tip, isler, geri: [{ yol: ['olaylar'], once: olaylar }] }, k), degisti: true };
}

// 3920: tezgâh o gün o vardiyada zaten çalışıyorsa (motorun takvimi, engine.js tezgâh penceresi) ek mesai normal vardiyaya yazılmış olur.
// Gün tezgâhın iş merkezi haftasından (hafta), yoksa atölyenin çalışma günlerinden; tatil kapalıdır. Kişinin el tezgâhı (kisi-) yalnız kendi
// vardiyasında, makine tezgâhı "Tezgâhın kendi vardiyası" kısıtı açıksa yalnız kendi listesinde çalışır. Kısıt kapalıysa motorun gevşetmesi
// izlenir (girdi.js GEVSEK): 'tatil' kapalıyken tatil çalışılır, 'calismaGunu' kapalıyken haftası olmayan tezgâh her gün bütün vardiyalarda.
const HAFTA_GUNU = ['paz', 'pzt', 'sal', 'car', 'per', 'cum', 'cmt'] as const;
// Kokpit'in taslak komutu (taslak-kurallar.ts ekMesaiUygula) ve atölye komutu (ekMesaiEkle) aynı kuralı buradan çağırır (Test1 T1).
export const EK_MESAI_KISIYE_YOK = 'Ek mesai makine tezgâhına açılır; kişinin fazla mesaisi Vardiya\'dan girilir.';
export const NORMAL_VARDIYA = 'Tezgâh o gün bu vardiyada zaten çalışıyor; ek mesai yalnız kapalı vardiyaya açılır.';
export const O_GUN_VARDIYA_YOK = 'Bu vardiya o gün yok; vardiya düzeni o tarihte değişiyor.';
export function normalVardiyadaMi(c: Nesne, D: Nesne, g: { tezgah: string; gun: number; vardiya: string }): boolean {
  const t = dizi(D.tezgahlar).find((x): x is Nesne => nesne(x) && String(x.id) === g.tezgah);
  const meta = nesne(D.meta) ? D.meta : {};
  const bas = typeof meta.baslangic === 'string' ? Date.parse(`${meta.baslangic.slice(0, 10)}T00:00:00Z`) : Number.NaN;
  if (t === undefined || !Number.isFinite(bas)) return false;
  const kapali = dizi(c.kapali).map(String);
  const gun = new Date(bas + g.gun * 86_400_000);
  if (!kapali.includes('tatil') && dizi(D.tatiller).some((x) => typeof x === 'string' && x.slice(0, 10) === gun.toISOString().slice(0, 10))) return false;
  const anahtar = HAFTA_GUNU[gun.getUTCDay()]!;
  const donem = donemSecici(D)(g.gun), { calismaGunleri } = gununDuzeni(D, donem), oGun = tezgahDuzeni(donem, t);
  const cg = nesne(calismaGunleri) ? calismaGunleri : {};
  const acik = nesne(oGun.hafta) ? dizi(oGun.hafta[anahtar]) : kapali.includes('calismaGunu') ? Object.values(cg).flatMap(dizi) : dizi(cg[anahtar]);
  if (!acik.map(String).includes(g.vardiya)) return false;
  const kisi = g.tezgah.startsWith('kisi-');
  const kendi = dizi(oGun.vardiyalar).map(String);
  if (kisi) return kendi.includes(g.vardiya);
  const kisitAcik = !kapali.includes('tvardiya');
  return !kisitAcik || kendi.length === 0 || kendi.includes(g.vardiya);
}

// Ek mesai (2053): tezgâha gün ve vardiya eklenir; motor o vardiyayı tezgâhın açık saatine katar (girdi.betik ekMesai). Geçmiş gün ve aynı
// satırın ikincisi eklenmez. Bekleyen satırı o tezgâhta planlı işlerin siparişlerini işaretler (istemci etkilenenIsler).
export function ekMesaiEkle(deger: unknown, g: Omit<EkMesaiEkleGovdesi, 'calismaSurumu'>, k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return cakisma('Çalışma kaydı okunamadı; sayfayı yenileyin.');
  const D = veriOf(deger);
  if (!kimligiVar(D.tezgahlar, 'id', g.tezgah)) return dogrulama('Tezgâh çalışmada yok.', 'tezgah');
  if (!duzenleri(D).some((y) => kimligiVar(y.vardiyalar, 'id', g.vardiya))) return dogrulama('Vardiya çalışmada yok.', 'vardiya');
  if (!kimligiVar(gununDuzeni(D, donemSecici(D)(g.gun)).vardiyalar, 'id', g.vardiya)) return dogrulama(O_GUN_VARDIYA_YOK, 'vardiya');
  // 3921-10: kişinin el tezgâhı plan taslağına ek mesai olarak yazılamaz (planlama-kurallar.ts calismaEkMesaisi sayı kimlik ister).
  if (g.tezgah.startsWith('kisi-')) return dogrulama(EK_MESAI_KISIYE_YOK, 'tezgah');
  const simdi = simdiSaati(deger, k.t);
  if (simdi === null) return cakisma(EKSENSIZ);
  if (g.gun < Math.floor(simdi / 24)) return dogrulama('Geçmiş güne ek mesai eklenemez.', 'gun');
  if (normalVardiyadaMi(deger, D, g)) return dogrulama(NORMAL_VARDIYA, 'vardiya');
  const satir = { m: g.tezgah, gun: g.gun, vardiya: g.vardiya };
  const eski = dizi(deger.ekMesai);
  if (eski.some((x) => nesne(x) && String(x.m) === g.tezgah && x.gun === g.gun && String(x.vardiya) === g.vardiya)) return { deger, degisti: false };
  const yeni = kopya(deger);
  yeni.ekMesai = [...eski, satir];
  const isler = tezgahtakiIsler(deger, g.tezgah);
  return { deger: isle(deger, yeni, { ne: 'Ek mesai eklendi', ayrinti: `${g.tezgah} · ${String(g.gun)}. gün · ${g.vardiya}`, isler, geri: [{ yol: ['ekMesai'], once: eski }] }, k), degisti: true };
}
