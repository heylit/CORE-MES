import { isle, type GeriYama, type KomutKisisi, type KomutSonucu } from './atolye-komutlari-kurallar.ts';

// 5518: taslaktaki sabitlemenin sahibi. Kilit ya ortak plandadır ya da kişinin bu taslakta yazdığı bir satırındır. Kişi kendi sabitlemesinden
// yetki istemeden vazgeçer; ortak plandakine dokunamaz. Taşıma aynı emrin öteki adımlarını da iter ve kilitler: bunlar kişinin seçimi
// değildir, taşınan işin sabitlemesi kalkınca birlikte kalkar, yoksa canlıya kimsenin istemediği kilit gider. Bilgi saklanmaz, taslak her
// oynatıldığında satırların yazdığı kilit farkından bulunur.

type Nesne = Record<string, unknown>;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const esit = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const kilitlerOf = (d: unknown): Nesne => (nesne(d) && nesne(d.locks) ? d.locks : {});
// Dizmenin koyduğu geçici kilit kişinin sabitlemesi değildir.
const kalici = (x: unknown): x is Nesne => nesne(x) && !x.gecici;

export interface KilitSahibi { satir: number; secildi: boolean; is: string | null }
// kalkan: ortak planda duran, ama önceki bir satırın yetkiyle kaldırdığı kilitler; sonradan yazılan kilit kişinindir.
export interface KilitDurumu { ortak: Nesne; sahip: ReadonlyMap<string, KilitSahibi>; kalkan: ReadonlySet<string> }
export const kilitDurumu = (ortakCalisma: unknown): KilitDurumu => ({ ortak: kilitlerOf(ortakCalisma), sahip: new Map(), kalkan: new Set() });

// Satır yazıldıktan sonra kilitlerin sahibi. isId: satır taşımaysa taşınan iş. Dizmenin kaydırdığı kilitte sahip değişmez, dizme için çağrılmaz.
export function kilitleriIsle(k: KilitDurumu, once: unknown, sonra: unknown, satir: number, isId: string | null): KilitDurumu {
  const a = kilitlerOf(once), b = kilitlerOf(sonra);
  const degisen = a === b ? [] : [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((id) => !esit(a[id], b[id]));
  // Önce itilen, sonra aynı saatine taşınan iş de artık seçilmiştir.
  const secilen = isId !== null && b[isId] !== undefined && k.sahip.get(isId)?.secildi === false && !degisen.includes(isId) ? [isId] : [];
  if (degisen.length === 0 && secilen.length === 0) return k;
  const sahip = new Map(k.sahip), kalkan = new Set(k.kalkan);
  for (const id of [...degisen, ...secilen]) {
    if (b[id] === undefined) { sahip.delete(id); if (k.ortak[id] !== undefined) kalkan.add(id); continue; }
    if (esit(b[id], k.ortak[id])) { sahip.delete(id); kalkan.delete(id); continue; }
    sahip.set(id, { satir, secildi: isId === null || id === isId || sahip.get(id)?.secildi === true, is: isId });
  }
  return { ...k, sahip, kalkan };
}

export const kilitliMi = (d: unknown, isId: string): boolean => kalici(kilitlerOf(d)[isId]);
// k verilmezse sahibi bilinmez, kilit ortak plandaymış gibi korunur.
export const ortakKilitliMi = (k: KilitDurumu | undefined, isId: string): boolean => k === undefined || (kalici(k.ortak[isId]) && !k.kalkan.has(isId));
export const ortakKilitliler = (k: KilitDurumu): string[] => Object.keys(k.ortak).filter((id) => ortakKilitliMi(k, id)).sort();

// İşin sabitlemesi ve onunla birlikte, aynı emirden, itilmiş kilitler kalkar: işin kendi taşımalarının ittikleri; iş de itilmişse onu iten
// satırın öteki ittikleri. Seçilmiş kilit durur, ortak planda da kilitli olan kardeş oradaki yerine döner. Kalkan yoksa null.
export function sabitlemesiz(d: Nesne, isId: string, k: KilitDurumu | undefined): { deger: Nesne; geri: GeriYama[] } | null {
  const locks = kilitlerOf(d);
  if (!kalici(locks[isId])) return null;
  const sahibi = k?.sahip.get(isId), emir = emirOf(isId);
  const kardesler = [...(k?.sahip ?? [])].flatMap(([id, s]) =>
    (id !== isId && emirOf(id) === emir && !s.secildi && kalici(locks[id]) && (s.is === isId || (sahibi?.secildi === false && s.satir === sahibi.satir)) ? [id] : []));
  const yeni = { ...locks };
  for (const id of [isId, ...kardesler]) {
    const eski = id === isId || k === undefined || k.kalkan.has(id) ? undefined : k.ortak[id];
    if (eski === undefined) delete yeni[id]; else yeni[id] = eski;
  }
  return { deger: { ...d, locks: yeni }, geri: [isId, ...kardesler].map((id) => ({ yol: ['locks'], id, once: locks[id] })) };
}

export const ORTAK_KILITLI = 'İş canlı planda sabitlenmiş.';
export const SONRADAN_KILITLENDI = 'Bu arada sabitlendi; sıra değişikliği uygulanmadı.';
const YETKISIZ = 'Canlı plandaki sabitlemeyi çözmek plan kilitleme yetkisi ister.';

// Sabitlemeyi çöz: iş yerinde kalır, bundan sonra dizmede yeri değişebilir. ortak: canlı plandaki sabitleme de çözülür (yetkiyle).
export function sabitlemeCozUygula(deger: unknown, g: { isId: string; ortak?: boolean | undefined }, kisi: KomutKisisi, k: KilitDurumu | undefined, oynatma = false): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  if (!kilitliMi(deger, g.isId)) return oynatma ? { deger, degisti: false } : { hata: { tur: 'cakisma', ileti: 'İş sabit değil; plan değişmiş olabilir, sayfayı yenileyin.' } };
  if (ortakKilitliMi(k, g.isId)) {
    if (g.ortak !== true) return oynatma ? { deger, degisti: false, uyari: 'Bu arada canlı planda sabitlendi; sabitleme çözülmedi.' } : { hata: { tur: 'cakisma', ileti: ORTAK_KILITLI } };
    if (!kisi.kilitYetkisi) return { hata: { tur: 'yetki', ileti: YETKISIZ } };
  }
  const r = sabitlemesiz(deger, g.isId, k)!;
  return { deger: cozulduYaz(deger, r, g.isId, kisi), degisti: true };
}
export const cozulduYaz = (once: Nesne, r: { deger: Nesne; geri: GeriYama[] }, isId: string, kisi: KomutKisisi): Nesne =>
  isle(once, structuredClone(r.deger), { ne: 'Sabitleme çözüldü', ayrinti: r.geri.map((x) => x.id).join(', '), isler: [emirOf(isId)], geri: r.geri, kilitsiz: true }, kisi);
