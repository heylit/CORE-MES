import { createHash } from 'node:crypto';
import type { TaslakAyarlari, TaslakCatismaKaynagi, TaslakCatismasi, TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { donemSecici, duzenleri, gununDuzeni, kisiVardiyasi } from '#paylasilan/vardiya-donemi.ts';
import { ESKI_BEKLEYEN } from './degisiklik-defteri-kurallar.ts';
import { cikarmaImzasi, geriKoy } from './cikarma-kurallar.ts';
import { emirRotasi, istasyonSiraKaldirUygula, istasyonSiraUygula } from './istasyon-sirasi-kurallar.ts';
import { kilitDurumu, kilitleriIsle, sabitlemeCozUygula, type KilitDurumu } from './kilit-sahibi-kurallar.ts';
import { istasyonSiralari } from './planlama-kurallar.ts';
import type { RotaKimlikleri } from './taslak-rota-kurallar.ts';
import type { TasimaTakvimi } from './plan-girdisi.ts';
import type { PlanaAlSatiri } from './plana-al-kurallar.ts';
import { plandanCikarAdi, plandanCikarUygula } from './plandan-cikar-kurallar.ts';
import type { PayBolmesi, TasimaSatiri } from './tasima-kurallar.ts';
import { EK_MESAI_KISIYE_YOK, IZ_SINIRI, NORMAL_VARDIYA, O_GUN_VARDIYA_YOK, isTasi, isle, normalVardiyadaMi, planaAl, simdiSaati, surenIs, durusunIsleri, type GeriYama, type KomutKisisi, type KomutSonucu } from './atolye-komutlari-kurallar.ts';

// 3282 1d: kişinin taslağının saf kuralları. Taslak komut listesidir; görünüm ve Uygula komutları güncel ortak çalışmaya sırayla yeniden
// oynatır (Risk K1: bekleyen satırı yalnız geri yama taşır, ileri farkı yoktur). Çatışma, taslak açıldığında alınan imzayla bugünkü
// imzanın farkıdır: başkasının yerini, kilidini ya da yönünü değiştirdiği emir ve tezgâh, plan ayarı değiştiyse bütün plan ('*').

type Nesne = Record<string, unknown>;

// 3282 1d-2: yeniden dizme komutu. Planı sunucu hesaplar ve yazar (Risk 1d-2 K1); onceki, planın hesaplandığı yerdir: dizme imzası
// (dizImzasi), önceki komut sayısı (K4) ve ortak çalışmanın veri sürümü. İmza ya da sıra tutmuyorsa plan bayattır, uygulanmaz. Yalnız veri
// sürümü tutmuyorsa (saha olayı, başlayan iş) plan yazılır ama güncel sayılmaz (K4a). Yalnız son dizme planı taşır.
// gorulen (5519): planı düşen dizmenin işlerin yerine yaptığı fark; sonraki komutlar oynatılırken kişinin o an gördüğü plandan hesaplanır.
// Fark taşıyan satırda onceki.imza, dizme imzasının özetidir (boyut).
// saha (5527): dizme hesaplanırken sahadaki işlerin hâli; sonradan değişenler plan yazılırken ortak plandan alınır. Yalnız planla birlikte durur.
// kilit (3538 b): dizmenin kilidini kaydırdığı işler (kilitKaydi); plan düşünce de kalır, sonraki dizmenin imzası kaymış kilitle hesaplandı.
// yedek (5518 D1b): planı düşen son dizmenin planı, Geri al onu aynen döndürsün diye. gorulen'den plan kurulmaz: gecikme özeti ve uyarılar
// orada yok. En çok bir dizme taşır; bütün imza ve saha planla birlikte durur, kilit satırda zaten kalır.
export interface DizYedegi { plan: Nesne; onceki: DizKomutu['onceki']; saha?: DizSahasi }
export interface DizKomutu { tur: 'diz'; isler: string[]; plan: Nesne | null; onceki: { imza: string; n: number; dataVer: number }; kilit?: KilitKaydi; gorulen?: GorulenFark; saha?: DizSahasi; yedek?: DizYedegi }
export type SatirKomutu = TaslakKomutu | DizKomutu;
const nesne = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const kopya = <T>(x: T): T => structuredClone(x);

// yon: emir başına yön (w.yonEmir); emir düzeyinde çatışır, plan ayarına girmez. Eski imzada yoksa boş sayılır.
// kapasite (3282 2a-1): tezgâh başına elle girilen duruşlar; eksen: planın başlangıç günü (saatler ona göre). mesai ve mesaiKisi (2a-2):
// tezgâh ve operatör başına ek mesai satırları. Hepsi bu alanlardan önce açılmış taslağın tabanında yoktur; yoksa karşılaştırılmaz (Risk 2a
// S4: boş sayılsa her tezgâh sahte çatışırdı).
export interface TaslakImzasi {
  yer: Record<string, string>; kilit: Record<string, string>; ayar: string; yon?: Record<string, string>; kapasite?: Record<string, string>; eksen?: string | null;
  mesai?: Record<string, string>; mesaiKisi?: Record<string, string>;
  // 3335-3b: adıma bildirilen ek süre (w.adimEk), işlem kimliğiyle; emir düzeyinde çatışır. Eski imzada yoksa boş sayılır.
  adimEk?: Record<string, string>;
  // 3335-3c: adıma bildirilen bekleme (w.adimBekle); aynı kural.
  adimBekle?: Record<string, string>;
  // 3488 c: elle bölme (çalışmanın elleBol'u); aynı kural.
  elleBol?: Record<string, string>;
  // 4211: elle plan sırası (w.sira), emir başına sıradaki yeri. Sıra tek kayıttır: başkasının herhangi bir sıra değişikliği sıra komutuyla
  // çatışır (Risk 4211-1; ayrık iki değişiklik yoksa sessizce ezilirdi). Eski imzada yoksa boş sayılır.
  sira?: Record<string, string>;
  // 4818: istasyonda elle sıra (w.istSira), tezgâh başına liste. Yalnız aynı tezgâhın sırası çatışır. Eski imzada yoksa boş sayılır.
  istSira?: Record<string, string>;
  // 5388: plandan çıkarılmış emirler (alt emirleriyle); emir düzeyinde çatışır. Eski imzada yoksa boş sayılır.
  cikarilan?: Record<string, string>;
  // 5557: taslak açıldığı günkü rotaların operasyon kimlikleri (taslak-rota-kurallar.ts). Karşılaştırılmaz; okurken anahtarlar bununla çevrilir.
  rota?: RotaKimlikleri;
}
// İmzaya giren plan ayarı alanları: Kokpit'in yazdığı çalışma ayarları ve kapalı kısıtlar (taslakAyarlari ile aynı küme).
const W_ALANLARI = ['dondurma', 'mat', 'yon'] as const;
const PARAM_ALANLARI = ['tampon', 'tamponZ', 'mesaiHafta', 'maxChg', 'geriTamponGun'] as const;

const yerYazisi = (x: unknown): string | null => (nesne(x) && x.m !== undefined && typeof x.S === 'number' ? `${String(x.m)}|${String(x.S)}` : null);

export function imza(c: unknown): TaslakImzasi {
  const d = nesne(c) ? c : {};
  const plan = nesne(d.plan) ? d.plan : {};
  const ops = nesne(plan.ops) ? plan.ops : {};
  const locks = nesne(d.locks) ? d.locks : {};
  const w = nesne(d.w) ? d.w : {}, param = nesne(d.param) ? d.param : {};
  const yer: Record<string, string> = {}, kilit: Record<string, string> = {};
  for (const [id, x] of Object.entries(ops)) { const y = yerYazisi(x); if (y !== null) yer[id] = y; }
  for (const [id, x] of Object.entries(locks)) { const y = yerYazisi(x); if (y !== null) kilit[id] = y; }
  // gerideTasinir yalnız yazılmışsa imzaya girer: alan eklenmeden önce açılmış taslağın imzası değişmez.
  const ayar = JSON.stringify([[...W_ALANLARI.map((k) => w[k] ?? null), ...(typeof w.gerideTasinir === 'boolean' ? [w.gerideTasinir] : [])], PARAM_ALANLARI.map((k) => param[k] ?? null), Array.isArray(d.kapali) ? [...d.kapali].map(String).sort() : [], ...(nesne(d.kisitKipi) ? [d.kisitKipi.aparat ?? null, d.kisitKipi.olcu ?? null, d.kisitKipi.takim ?? null] : [])]);
  const yon = Object.fromEntries(Object.entries(nesne(w.yonEmir) ? w.yonEmir : {}).filter(([, v]) => v === 'ileri' || v === 'geri').map(([id, v]) => [id, String(v)]));
  const D = nesne(d.D) ? d.D : {}, meta = nesne(D.meta) ? D.meta : {};
  return { yer, kilit, ayar, yon, kapasite: kapasiteImzasi(d), eksen: typeof meta.baslangic === 'string' ? meta.baslangic : null, ...mesaiImzasi(d), adimEk: adimEkImzasi(w), adimBekle: adimBekleImzasi(w), elleBol: elleBolImzasi(d), sira: siraImzasi(w), istSira: Object.fromEntries([...istasyonSiralari(w)].map(([m, l]) => [m, JSON.stringify(l)])), cikarilan: cikarmaImzasi(d) };
}

// Elle plan sırası (4211): w.sira, emir kimlikleri baştan sona; geçersiz satır ve tekrar okunmaz.
export const elleSira = (w: unknown): string[] => {
  const l = nesne(w) && Array.isArray(w.sira) ? w.sira : [];
  return [...new Set(l.filter((x): x is string => typeof x === 'string' && x !== ''))];
};
const siraImzasi = (w: Nesne): Record<string, string> => Object.fromEntries(elleSira(w).map((id, i) => [id, String(i)]));
const imzaSirasi = (x: Record<string, string> | undefined): string[] => Object.entries(x ?? {}).sort((a, b) => Number(a[1]) - Number(b[1])).map(([id]) => id);
const imzaListeleri = (x: Record<string, string> | undefined): [string, string[]][] => Object.entries(x ?? {}).map(([m, l]) => [m, JSON.parse(l) as string[]]);
// Sırası değişen emirler: iki sıra arasında yeri farklı olan ya da yalnız birinde bulunan.
export function siraFarki(a: readonly string[], b: readonly string[]): string[] {
  const ya = new Map(a.map((id, i) => [id, i])), yb = new Map(b.map((id, i) => [id, i]));
  return [...new Set([...a, ...b])].filter((id) => ya.get(id) !== yb.get(id));
}

// Adıma bildirilen ek süre: geçerli satır sayı taşıyan ekSaat ve bitis0'dır; anahtarlar sıralı yazılır.
type AdimEki = { ekSaat: number; bitis0: number };
const adimEkleri = (w: Nesne): Record<string, AdimEki> => Object.fromEntries(Object.entries(nesne(w.adimEk) ? w.adimEk : {})
  .flatMap(([id, x]) => (nesne(x) && typeof x.ekSaat === 'number' && typeof x.bitis0 === 'number' ? [[id, { ekSaat: x.ekSaat, bitis0: x.bitis0 }] as const] : []))
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const adimEkImzasi = (w: Nesne): Record<string, string> => Object.fromEntries(Object.entries(adimEkleri(w)).map(([id, x]) => [id, `${String(x.ekSaat)}|${String(x.bitis0)}`]));

// Adıma bildirilen bekleme: geçerli satır sayı taşıyan kadar ve bilinen nedendir; anahtarlar sıralı yazılır.
export type BeklemeNedeni = 'malzeme' | 'kisi';
type AdimBeklemesi = { kadar: number; neden: BeklemeNedeni };
const adimBeklemeleri = (w: Nesne): Record<string, AdimBeklemesi> => Object.fromEntries(Object.entries(nesne(w.adimBekle) ? w.adimBekle : {})
  .flatMap(([id, x]) => (nesne(x) && typeof x.kadar === 'number' && (x.neden === 'malzeme' || x.neden === 'kisi') ? [[id, { kadar: x.kadar, neden: x.neden }] as const] : []))
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const adimBekleImzasi = (w: Nesne): Record<string, string> => Object.fromEntries(Object.entries(adimBeklemeleri(w)).map(([id, x]) => [id, `${String(x.kadar)}|${x.neden}`]));

// Elle girilen duruş: otomatik olmayan (oto taşımayan) down satırı. Otomatik satırlar arızadan ve bakım planından gelir (motor/girdi.js
// otoArizaUygula, otoBakimUygula); imzaya girmez, silinmez (Risk 2a S3, S5).
type Durus = { m: string; from: number; to: number };
const elleDuruslar = (c: unknown): Durus[] => (nesne(c) && Array.isArray(c.down) ? c.down : [])
  .filter((x): x is Nesne => nesne(x) && !x.oto && typeof x.from === 'number' && typeof x.to === 'number')
  .map((x) => ({ m: String(x.m), from: x.from as number, to: x.to as number }));
function kapasiteImzasi(c: unknown): Record<string, string> {
  const t: Record<string, [number, number][]> = {};
  for (const x of elleDuruslar(c)) (t[x.m] ??= []).push([x.from, x.to]);
  return Object.fromEntries(Object.entries(t).map(([m, l]) => [m, JSON.stringify(l.sort((a, b) => a[0] - b[0] || a[1] - b[1]))]));
}
// Ek mesai (3282 2a-2): tezgâh, gün ve vardiya bir satırdır; operatör (personel) boş olabilir.
type EkMesai = { m: string; gun: number; vardiya: string; personel: string | null };
const ekMesailer = (c: unknown): EkMesai[] => (nesne(c) && Array.isArray(c.ekMesai) ? c.ekMesai : [])
  .filter((x): x is Nesne => nesne(x) && typeof x.gun === 'number')
  .map((x) => ({ m: String(x.m), gun: x.gun as number, vardiya: String(x.vardiya), personel: x.personel == null ? null : String(x.personel) }));
function mesaiImzasi(c: unknown): { mesai: Record<string, string>; mesaiKisi: Record<string, string> } {
  const t: Record<string, string[]> = {}, k: Record<string, string[]> = {};
  for (const e of ekMesailer(c)) {
    (t[e.m] ??= []).push(`${String(e.gun)}|${e.vardiya}|${e.personel ?? ''}`);
    if (e.personel !== null) (k[e.personel] ??= []).push(`${String(e.gun)}|${e.vardiya}|${e.m}`);
  }
  const yaz = (x: Record<string, string[]>) => Object.fromEntries(Object.entries(x).map(([a, l]) => [a, JSON.stringify(l.sort())]));
  return { mesai: yaz(t), mesaiKisi: yaz(k) };
}
const DURUS_KOMUTLARI = new Set(['durus', 'durus-sil']);
const MESAI_KOMUTLARI = new Set(['ek-mesai', 'ek-mesai-sil']);
// Saat ya da gün taşıyan komutlar girildikleri eksene bağlıdır: adım uzadı bildirildiği andaki planlı bitişi, bekleme bekleme anını, taşıma ve
// plana alma bırakılan saati taşır.
const EKSENLI_KOMUTLAR = new Set([...DURUS_KOMUTLARI, ...MESAI_KOMUTLARI, 'adim-uzadi', 'adim-bekler', 'tasi', 'plana-al']);

// İşlem kimliği 'emir.adım' (motorun kimliği; paralel pay '~n' eki taşır). Emir kimliği son noktadan öncesidir.
export const emirOf = (isId: string): string => { const i = isId.lastIndexOf('.'); return i > 0 ? isId.slice(0, i) : isId; };
const tezgahOf = (y: string | undefined): string | null => (y === undefined ? null : y.slice(0, y.lastIndexOf('|')));

// Komutun dokunduğu anahtarlar. Taşımada işin eski tezgâhı taban imzasından okunur.
export function komutAnahtarlari(k: SatirKomutu, taban: TaslakImzasi): string[] {
  switch (k.tur) {
    // Dizmenin geçerliliği çatışmayla değil bayatlıkla ölçülür: başkasının değişikliği ya da düşen önceki komut onu bayatlatır.
    case 'diz': return [];
    case 'tasi': {
      const eski = tezgahOf(taban.yer[k.isId]);
      return [`emir:${emirOf(k.isId)}`, `tezgah:${k.tezgah}`, ...(eski !== null && eski !== k.tezgah ? [`tezgah:${eski}`] : [])];
    }
    case 'plana-al': return [`emir:${k.emirId}`, `tezgah:${k.tezgah}`, ...(k.adimlar ?? []).map((a) => `tezgah:${a.tezgah}`)];
    case 'plandan-cikar': return [...new Set(k.emirler)].map((id) => `emir:${id}`);
    case 'yon': return [`emir:${k.emirId}`];
    // Bütün sıra ('sira') ve sırada yeri değişen her emir; taban sırası imzadan okunur.
    case 'sira': return ['sira', ...siraFarki(imzaSirasi(taban.sira), k.sira).map((id) => `emir:${id}`)];
    // Bırakılan tezgâhın sırası, işin taslak açıldığında listesinde durduğu tezgâhın sırası ve işin emri.
    case 'istasyon-sira': return [...new Set([k.tezgah, ...imzaListeleri(taban.istSira).flatMap(([m, l]) => (l.includes(k.isId) ? [m] : []))])].map((m) => `istsira:${m}`).concat(`emir:${emirOf(k.isId)}`);
    case 'istasyon-sira-kaldir': return [...new Set(k.tezgahlar)].map((m) => `istsira:${m}`);
    case 'adim-uzadi': case 'adim-uzadi-sil': case 'adim-bekler': case 'adim-bekler-sil': case 'sabitleme-coz': return [`emir:${emirOf(k.isId)}`];
    case 'elle-bol': return [`emir:${emirOf(k.isId)}`, ...[...new Set(k.paylar.map((p) => p.tezgah))].map((t) => `tezgah:${t}`)];
    case 'elle-bol-sil': return [`emir:${emirOf(k.isId)}`];
    case 'yeniden-planla': return k.isler.includes('*') ? ['*'] : [...new Set(k.isler)].map((id) => `emir:${id}`);
    case 'ayar': return ['*'];
    case 'durus': case 'durus-sil': case 'ek-mesai-sil': return [`tezgah:${k.tezgah}`];
    // Risk 2a S10: operatörün başka bir ek mesaisi de çatışır (aynı kişi aynı pencerede iki tezgâhta olamaz).
    case 'ek-mesai': return [`tezgah:${k.tezgah}`, ...(k.personel === null ? [] : [`kisi:${k.personel}`])];
  }
}

// Başkasının taslak açıldığından beri değiştirdikleri: yeri ya da kilidi değişen işlerin emirleri ve eski ile yeni tezgâhları, yönü değişen
// emirler, elle sıra değiştiyse sira; plan ayarı
// değiştiyse '*'. Kendi taslağı ortak çalışmaya yazılmadığı için bu fark yalnız başkasınındır.
export function digerDegisiklikleri(taban: TaslakImzasi, simdi: TaslakImzasi): {
  emir: Set<string>; tezgah: Set<string>; kisi: Set<string>; istSira: Set<string>; sira: boolean; hepsi: boolean; bos: boolean; kapasiteBilinmez: boolean; mesaiBilinmez: boolean;
} {
  const emir = new Set<string>(), tezgah = new Set<string>(), kisi = new Set<string>(), istSira = new Set<string>();
  for (const [a, b] of [[taban.yer, simdi.yer], [taban.kilit, simdi.kilit]] as const) {
    for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[id] === b[id]) continue;
      emir.add(emirOf(id));
      for (const t of [tezgahOf(a[id]), tezgahOf(b[id])]) if (t !== null) tezgah.add(t);
    }
  }
  const ty = taban.yon ?? {}, sy = simdi.yon ?? {};
  for (const id of new Set([...Object.keys(ty), ...Object.keys(sy)])) if (ty[id] !== sy[id]) emir.add(id);
  const tc = taban.cikarilan ?? {}, sc = simdi.cikarilan ?? {};
  for (const id of new Set([...Object.keys(tc), ...Object.keys(sc)])) if (tc[id] !== sc[id]) emir.add(id);
  const te = taban.adimEk ?? {}, se = simdi.adimEk ?? {};
  for (const id of new Set([...Object.keys(te), ...Object.keys(se)])) if (te[id] !== se[id]) emir.add(emirOf(id));
  const tb = taban.adimBekle ?? {}, sb = simdi.adimBekle ?? {};
  for (const id of new Set([...Object.keys(tb), ...Object.keys(sb)])) if (tb[id] !== sb[id]) emir.add(emirOf(id));
  const tl = taban.elleBol ?? {}, sl = simdi.elleBol ?? {};
  for (const id of new Set([...Object.keys(tl), ...Object.keys(sl)])) if (tl[id] !== sl[id]) emir.add(emirOf(id));
  const sira = siraFarki(imzaSirasi(taban.sira), imzaSirasi(simdi.sira)).length > 0;
  // Başkasının değiştirdiği kapasite o tezgâhı, eksenin kayması bütün planı etkiler (saatler başka güne düşer; Risk 2a S2).
  const tk = taban.kapasite, sk = simdi.kapasite ?? {};
  if (tk !== undefined) for (const m of new Set([...Object.keys(tk), ...Object.keys(sk)])) if (tk[m] !== sk[m]) tezgah.add(m);
  const fark = (a: Record<string, string> | undefined, b: Record<string, string> | undefined, hedef: Set<string>): void => {
    if (a === undefined) return;
    const bb = b ?? {};
    for (const x of new Set([...Object.keys(a), ...Object.keys(bb)])) if (a[x] !== bb[x]) hedef.add(x);
  };
  fark(taban.istSira ?? {}, simdi.istSira, istSira);
  // Listeye giren, listeden çıkan iş emriyle de çatışır (iki kişi aynı işi ayrı tezgâhların sırasına koyarsa).
  const uyeler = (x: Record<string, string> | undefined): Set<string> => new Set(imzaListeleri(x).flatMap(([m, l]) => l.map((id) => `${m}|${id}`)));
  const ui = uyeler(taban.istSira), us = uyeler(simdi.istSira);
  for (const x of [...ui, ...us]) if (ui.has(x) !== us.has(x)) emir.add(emirOf(x.slice(x.indexOf('|') + 1)));
  fark(taban.mesai, simdi.mesai, tezgah);
  fark(taban.mesaiKisi, simdi.mesaiKisi, kisi);
  const hepsi = taban.ayar !== simdi.ayar || (taban.eksen !== undefined && taban.eksen !== (simdi.eksen ?? null));
  return {
    emir, tezgah, kisi, istSira, sira, hepsi, bos: !hepsi && !sira && istSira.size === 0 && emir.size === 0 && tezgah.size === 0 && kisi.size === 0,
    kapasiteBilinmez: tk === undefined, mesaiBilinmez: taban.mesai === undefined,
  };
}

type Diger = ReturnType<typeof digerDegisiklikleri>;

// 3733: araya giren değişiklik kaynağına göre ayrılır. Taban ile şimdi arasındaki her yazma (ortak çalışmanın bir sürümünden sonrakine geçiş)
// yazanı ve o yazmanın defter satırlarıyla gelir. Defter satırlarının hepsi veri yenilemesiyse (başka sayfanın farkı, bekleyen kimliği
// 'dis-'; "kaynak" ya da "uygulandi") yazma çatışma sayılmaz: taslağın komutları güncel verinin üstünde oynatılır. Öteki yazmalar kişiye
// göre: kişinin kendisi (başka pencere) ya da başkası; ikisi de yalnız komutun dokunduğu anahtarda sorulur. Plan ayarı kim yaptıysa adıyla,
// plan ekseni kayması sistem adıyla bütün planda ('*') sorulur. Bir anahtar yalnız taban ile şimdi arasında hâlâ farklıysa sayılır.
export const VERI_YENILEMESI_ONEKI = 'dis-';
export const SIZ_BASKA_PENCERE = 'Siz (başka pencerede)';
export interface AraDefterSatiri { bekleyenId: string; ne: string; ayrinti: string }
export interface AraYazma {
  kisiId: number | null; kim: string; zaman: string | null; defter: readonly AraDefterSatiri[];
  // Yazmanın önceki ve sonraki imzası; okunmadıysa null (kaynak o zaman toplam farktan kurulur).
  once: TaslakImzasi | null; sonra: TaslakImzasi | null;
  // Defter satırı yoksa yazmanın kendi izindeki ilk satır.
  iz?: { ne: string; ayrinti: string } | null;
}
export interface AraDegisiklik { kaynak: TaslakCatismaKaynagi; d: Diger }

const tarafsizMi = (id: string): boolean => id === ESKI_BEKLEYEN || id.startsWith('plan:');
export const veriYenilemesiMi = (y: Pick<AraYazma, 'defter'>): boolean =>
  y.defter.some((x) => x.bekleyenId.startsWith(VERI_YENILEMESI_ONEKI)) && y.defter.every((x) => x.bekleyenId.startsWith(VERI_YENILEMESI_ONEKI) || tarafsizMi(x.bekleyenId));
const AYRINTI_KISA = 120;
const kisaAyrinti = (s: string): string => (s.length > AYRINTI_KISA ? `${s.slice(0, AYRINTI_KISA - 1)}…` : s);
function yazmaNesi(y: AraYazma): { ne: string; ayrinti: string } {
  const x = y.defter.find((r) => !r.bekleyenId.startsWith(VERI_YENILEMESI_ONEKI) && !tarafsizMi(r.bekleyenId)) ?? y.iz ?? null;
  return x === null ? { ne: 'Plan kaydedildi', ayrinti: '' } : { ne: x.ne, ayrinti: kisaAyrinti(x.ayrinti) };
}
const bosFark = (): Diger => ({ emir: new Set(), tezgah: new Set(), kisi: new Set(), istSira: new Set(), sira: false, hepsi: false, bos: true, kapasiteBilinmez: false, mesaiBilinmez: false });
const hepsiFarki = (t: Diger): Diger => ({ ...bosFark(), hepsi: true, bos: false, kapasiteBilinmez: t.kapasiteBilinmez, mesaiBilinmez: t.mesaiBilinmez });
// Yazmanın farkı, taban ile şimdi arasında hâlâ duran farkla kesişir (geri alınan değişiklik sorulmaz); plan ayarı ayrı kaynaktır.
function kesisim(y: Diger, t: Diger): Diger {
  const kes = (a: Set<string>, b: Set<string>) => new Set([...a].filter((x) => b.has(x)));
  const emir = kes(y.emir, t.emir), tezgah = kes(y.tezgah, t.tezgah), kisi = kes(y.kisi, t.kisi), istSira = kes(y.istSira, t.istSira), sira = y.sira && t.sira;
  return { emir, tezgah, kisi, istSira, sira, hepsi: false, bos: !sira && istSira.size === 0 && emir.size === 0 && tezgah.size === 0 && kisi.size === 0, kapasiteBilinmez: t.kapasiteBilinmez, mesaiBilinmez: t.mesaiBilinmez };
}

// yazmalar null: taban ile şimdi arasındaki yazmalar bilinmiyor; bütün fark başkasınınki sayılır (3733'ten önceki davranış).
// eksik: tabana kadar uzanan geçmiş tutulmamış ya da yazmalar okunmadı; kaynaklar yazanlardan, fark toplamdan kurulur.
export function araDegisiklikleri(taban: TaslakImzasi, simdi: TaslakImzasi, yazmalar: readonly AraYazma[] | null, kisiId: number, eksik = false): AraDegisiklik[] {
  const t = digerDegisiklikleri(taban, simdi);
  const ayarDegisti = taban.ayar !== simdi.ayar;
  const eksenDegisti = taban.eksen !== undefined && taban.eksen !== (simdi.eksen ?? null);
  const l: AraDegisiklik[] = [];
  if (eksenDegisti) {
    l.push({ kaynak: { sinif: 'eksen', kim: 'Sistem', zaman: null, ne: 'Plan ekseni kaydı', ayrinti: `${taban.eksen ?? '-'} → ${simdi.eksen ?? '-'}` }, d: hepsiFarki(t) });
  }
  if (yazmalar === null) {
    if (ayarDegisti) l.push({ kaynak: { sinif: 'ayar', kim: 'Başkası', zaman: null, ne: 'Plan ayarı değişti', ayrinti: '' }, d: hepsiFarki(t) });
    const d = { ...t, hepsi: false, bos: !t.sira && t.istSira.size === 0 && t.emir.size === 0 && t.tezgah.size === 0 && t.kisi.size === 0 };
    if (!d.bos || d.kapasiteBilinmez || d.mesaiBilinmez) l.push({ kaynak: { sinif: 'diger', kim: 'Başkası', zaman: null, ne: 'Plan değişti', ayrinti: '' }, d });
    return l;
  }
  const kisiYazmalari = yazmalar.filter((y) => !veriYenilemesiMi(y));
  const etiket = (y: AraYazma): string => (y.kisiId === kisiId ? SIZ_BASKA_PENCERE : y.kim);
  const kaynak = (y: AraYazma, sinif: TaslakCatismaKaynagi['sinif']): TaslakCatismaKaynagi => ({ sinif, kim: etiket(y), zaman: y.zaman, ...yazmaNesi(y) });
  if (eksik || kisiYazmalari.some((y) => y.once === null || y.sonra === null)) {
    if (kisiYazmalari.length === 0) return l;
    const baskasi = kisiYazmalari.filter((y) => y.kisiId !== kisiId);
    const temsil = baskasi.length > 0 ? baskasi : kisiYazmalari;
    const son = temsil.at(-1)!;
    const kim = [...new Set(temsil.map(etiket))].join(', ');
    const ozet = { kim, zaman: son.zaman, ...yazmaNesi(son) };
    if (ayarDegisti) l.push({ kaynak: { sinif: 'ayar', ...ozet }, d: hepsiFarki(t) });
    const d = kesisim(t, t);
    if (!d.bos) l.push({ kaynak: { sinif: baskasi.length > 0 ? 'diger' : 'ben', ...ozet }, d });
    return l;
  }
  let ayarAciklandi = false;
  for (const y of kisiYazmalari) {
    const yd = digerDegisiklikleri(y.once!, y.sonra!);
    if (ayarDegisti && y.once!.ayar !== y.sonra!.ayar) { l.push({ kaynak: kaynak(y, 'ayar'), d: hepsiFarki(t) }); ayarAciklandi = true; }
    const d = kesisim(yd, t);
    // Tabanında kapasite ya da ek mesai olmayan taslakta o komutlar yine sorulur (catisanAnahtarlar).
    if (!d.bos || d.kapasiteBilinmez || d.mesaiBilinmez) l.push({ kaynak: kaynak(y, y.kisiId === kisiId ? 'ben' : 'diger'), d });
  }
  if (ayarDegisti && !ayarAciklandi) l.push({ kaynak: { sinif: 'ayar', kim: 'Sistem', zaman: null, ne: 'Plan ayarı değişti', ayrinti: '' }, d: hepsiFarki(t) });
  return l;
}

const anahtarAdi = (a: string): string => (a === '*' ? 'Plan ayarı ya da bütün plan' : a === 'sira' ? 'Plan sırası' : a.startsWith('istsira:') ? `${a.slice(8)} tezgâhının elle sırası` : a.startsWith('emir:') ? `${a.slice(5)} emri`
  : a.startsWith('kisi:') ? `${a.slice(5)} numaralı operatör` : `${a.slice(7)} tezgâhı`);

// Komutun çatıştığı anahtarlar: '*' komutu başkasının herhangi bir değişikliğiyle, başkasının ayar değişikliği her komutla, öteki komut
// aynı emir ya da tezgâhla çatışır (Risk açık b: emir düzeyi yetmez, kaynak da).
function catisanAnahtarlar(d: Diger, komut: SatirKomutu, taban: TaslakImzasi): string[] {
  const ak = komutAnahtarlari(komut, taban);
  // Tabanında kapasite olmayan taslakta başkasının o tezgâhın kapasitesine dokunup dokunmadığı bilinmez: kapasite komutu hep sorulur.
  if ((d.kapasiteBilinmez && DURUS_KOMUTLARI.has(komut.tur)) || (d.mesaiBilinmez && MESAI_KOMUTLARI.has(komut.tur))) return d.hepsi ? ['*'] : ak;
  if (d.bos) return [];
  if (ak.length === 0) return [];
  if (d.hepsi || ak.includes('*')) return ['*'];
  return ak.filter((a) => (a === 'sira' && d.sira) || (a.startsWith('istsira:') && d.istSira.has(a.slice(8))) || (a.startsWith('emir:') && d.emir.has(a.slice(5))) || (a.startsWith('tezgah:') && d.tezgah.has(a.slice(7)))
    || (a.startsWith('kisi:') && d.kisi.has(a.slice(5))));
}
const kaynakliAnahtarlar = (ara: readonly AraDegisiklik[], komut: SatirKomutu, taban: TaslakImzasi): { a: string; k: TaslakCatismaKaynagi }[] =>
  ara.flatMap((x) => catisanAnahtarlar(x.d, komut, taban).map((a) => ({ a, k: x.kaynak })));
const tekAnahtarlar = (ara: readonly AraDegisiklik[] | undefined, taban: TaslakImzasi, simdi: TaslakImzasi, komut: SatirKomutu): string[] =>
  ara === undefined ? catisanAnahtarlar(digerDegisiklikleri(taban, simdi), komut, taban) : [...new Set(kaynakliAnahtarlar(ara, komut, taban).map((x) => x.a))];

// Çatışmalar anahtar başına, komut adları kişinin okuyacağı satırlardır. ara verilirse (3733) her anahtar kaynaklarını taşır; verilmezse
// bütün fark başkasınınki sayılır.
export function catismalar(taban: TaslakImzasi, simdi: TaslakImzasi, komutlar: readonly { komut: SatirKomutu; ne: string }[], ara?: readonly AraDegisiklik[]): TaslakCatismasi[] {
  const m = new Map<string, { komutlar: string[]; kaynaklar: TaslakCatismaKaynagi[] }>();
  const ekle = (a: string, ne: string, k: TaslakCatismaKaynagi | null): void => {
    const x = m.get(a) ?? { komutlar: [], kaynaklar: [] };
    if (!x.komutlar.includes(ne)) x.komutlar.push(ne);
    if (k !== null && !x.kaynaklar.some((y) => y.sinif === k.sinif && y.kim === k.kim && y.zaman === k.zaman && y.ne === k.ne)) x.kaynaklar.push(k);
    m.set(a, x);
  };
  for (const { komut, ne } of komutlar) {
    if (ara === undefined) for (const a of tekAnahtarlar(undefined, taban, simdi, komut)) ekle(a, ne, null);
    else for (const { a, k } of kaynakliAnahtarlar(ara, komut, taban)) ekle(a, ne, k);
  }
  return [...m].map(([anahtar, x]) => ({ anahtar, ad: anahtarAdi(anahtar), komutlar: x.komutlar, ...(ara === undefined ? {} : { kaynaklar: x.kaynaklar }) }));
}

// Seçime göre kalan komutlar: çatıştığı anahtarlardan biri 'onun' seçilen komut düşer. Seçilmemiş çatışma varsa null (seçim istenir).
export function secimeGore<T extends { komut: SatirKomutu; hesap?: KomutHesabi }>(taban: TaslakImzasi, simdi: TaslakImzasi, l: readonly T[], secim: Readonly<Record<string, 'benim' | 'onun'>>, ara?: readonly AraDegisiklik[]): T[] | null {
  const anahtarlar = l.map(({ komut }) => tekAnahtarlar(ara, taban, simdi, komut));
  if (anahtarlar.some((ak) => ak.some((a) => secim[a] === undefined))) return null;
  const duser = anahtarlar.map((ak) => ak.some((a) => secim[a] === 'onun')), ilk = duser.indexOf(true);
  // Düşen satırdan sonraki hesaplar o satır varken yapılmıştı.
  return l.filter((_, i) => !duser[i]).map((s) => { if (ilk < 0 || l.indexOf(s) < ilk || s.hesap === undefined) return s; const { hesap: _, ...kalan } = s; return kalan as T; });
}

// Ayar komutu: çalışmanın w ve param alanları ile kapalı kısıtlar. Değişmeyen alan yazılmaz; hiçbiri değişmezse degisti false.
export function ayarUygula(deger: unknown, a: TaslakAyarlari, ayrinti: string, k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const yeni = kopya(deger);
  const w: Nesne = nesne(yeni.w) ? yeni.w : (yeni.w = {}) as Nesne;
  const param: Nesne = nesne(yeni.param) ? yeni.param : (yeni.param = {}) as Nesne;
  // Süre ayarı gelmediyse çalışmanın verisine dokunulmaz.
  const sureAyari = a.ayarlar ?? {};
  const D: Nesne = Object.keys(sureAyari).length === 0 ? {} : nesne(yeni.D) ? yeni.D : (yeni.D = {}) as Nesne;
  const ayarlar: Nesne = Object.keys(sureAyari).length === 0 ? {} : nesne(D.ayarlar) ? D.ayarlar : (D.ayarlar = {}) as Nesne;
  const geri: GeriYama[] = [];
  for (const [yol, hedef, alanlar] of [[['w'], w, a.w], [['param'], param, a.param], [['D', 'ayarlar'], ayarlar, sureAyari]] as const) {
    for (const [id, v] of Object.entries(alanlar)) {
      if (v === undefined || hedef[id] === v) continue;
      geri.push(hedef[id] === undefined ? { yol: [...yol], id } : { yol: [...yol], id, once: hedef[id] });
      hedef[id] = v;
    }
  }
  const kapali = Array.isArray(deger.kapali) ? deger.kapali.map(String) : [];
  const yeniKapali = [...kapali.filter((x) => !a.ac.includes(x)), ...a.kapat.filter((x) => !kapali.includes(x))];
  // 3652: kip yazılınca eski kapali listesindeki aparat ve kalibrasyon bitleri kipe çevrilip listeden düşer (eski bit okunurken Uyari'ydı; aparat biti takımı da kapsıyordu).
  const kipYazisi = a.kisitKipi !== undefined && Object.keys(a.kisitKipi).length > 0;
  if (kipYazisi) {
    const eskiKip = nesne(deger.kisitKipi) ? deger.kisitKipi : {};
    const eskiAparat = yeniKapali.includes('aparat'), eskiOlcu = yeniKapali.includes('kalibrasyon');
    const kip = (v: unknown, eski: boolean): string => (v === 'acik' || v === 'uyari' || v === 'kapali' ? v : eski ? 'uyari' : 'acik');
    const onceki = { aparat: kip(eskiKip.aparat, eskiAparat), takim: kip(eskiKip.takim, eskiAparat), olcu: kip(eskiKip.olcu, eskiOlcu) };
    const sonraki = { ...onceki, ...a.kisitKipi };
    const ayniKip = nesne(deger.kisitKipi) && (['aparat', 'takim', 'olcu'] as const).every((t) => eskiKip[t] === sonraki[t]);
    if (!ayniKip) {
      yeni.kisitKipi = sonraki;
      geri.push(deger.kisitKipi === undefined ? { yol: ['kisitKipi'] } : { yol: ['kisitKipi'], once: deger.kisitKipi });
    }
    for (let i = yeniKapali.length - 1; i >= 0; i--) if (yeniKapali[i] === 'aparat' || yeniKapali[i] === 'kalibrasyon') yeniKapali.splice(i, 1);
  }
  if (yeniKapali.length !== kapali.length || yeniKapali.some((x, i) => x !== kapali[i])) { geri.push({ yol: ['kapali'], once: kapali }); yeni.kapali = yeniKapali; }
  if (geri.length === 0) return { deger, degisti: false };
  return { deger: isle(deger, yeni, { ne: 'Plan ayarı değişti', ayrinti, isler: ['*'], geri }, k), degisti: true };
}

// Emrin yönü (3282 1c): w.yonEmir; 'plan' emrin satırını siler. Emir çalışmada olmalı. 4363: yön ve sıra komutunun satırı `kilitsiz`dır;
// dizme o emirlerde bölgenin geçici kilidini tutmaz, yoksa yakın işler eski yönde ve sırada kalırdı (elle kilit durur).
export function yonUygula(deger: unknown, emirId: string, yon: 'plan' | 'ileri' | 'geri', k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const D = nesne(deger.D) ? deger.D : {};
  if (!(Array.isArray(D.siparisler) && D.siparisler.some((s) => nesne(s) && String(s.id) === emirId))) {
    return { hata: { tur: 'dogrulama', ileti: 'Emir çalışmada yok.', alan: 'emirId' } };
  }
  const w = nesne(deger.w) ? deger.w : {};
  const eski = nesne(w.yonEmir) ? w.yonEmir : {};
  const simdi = eski[emirId] === 'geri' || eski[emirId] === 'ileri' ? eski[emirId] : 'plan';
  if (simdi === yon) return { deger, degisti: false };
  const { [emirId]: _, ...kalan } = eski;
  const yeni = kopya(deger);
  (yeni.w as Nesne | undefined) ??= {};
  (yeni.w as Nesne).yonEmir = yon === 'plan' ? kalan : { ...kalan, [emirId]: yon };
  const geri: GeriYama[] = [w.yonEmir === undefined ? { yol: ['w'], id: 'yonEmir' } : { yol: ['w'], id: 'yonEmir', once: w.yonEmir }];
  const ad = (y: string) => (y === 'plan' ? 'planınki' : y === 'geri' ? 'teslimden geriye' : 'ileriye');
  return { deger: isle(deger, yeni, { ne: 'Emrin yönü değişti', ayrinti: `${emirId}: ${ad(simdi)} → ${ad(yon)}`, isler: [emirId], geri, kilitsiz: true }, k), degisti: true };
}

// Elle plan sırası (4211, karar 2 a kesin): w.sira yeni listeyle değişir; boş liste alanı kaldırır. Çalışmada olmayan emir (bitti ya da
// kalktı) sıradan düşer, komut yine uygulanır: taslak oynatılırken biten bir emir bütün sırayı bozmasın. Dizme yalnız isler'i (yeri değişen
// ve aradaki emirler) yeniden dizer; öteki işler yerinde kalır. Geri al eski listeyi getirir.
export function siraUygula(deger: unknown, sira: readonly string[], isler: readonly string[], k: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  if (!nesne(deger.plan)) return { hata: { tur: 'cakisma', ileti: 'Henüz plan yok; önce planı kurun.' } };
  const D = nesne(deger.D) ? deger.D : {};
  const var_ = new Set(Array.isArray(D.siparisler) ? D.siparisler.flatMap((s) => (nesne(s) ? [String(s.id)] : [])) : []);
  const w = nesne(deger.w) ? deger.w : {};
  const eski = elleSira(w), yeniSira = [...new Set(sira)].filter((id) => var_.has(id));
  const dizilecek = [...new Set(isler)].filter((id) => var_.has(id));
  if (dizilecek.length === 0 || siraFarki(eski, yeniSira).length === 0) return { deger, degisti: false };
  const yeni = kopya(deger);
  const { sira: _, ...kalan } = w;
  yeni.w = yeniSira.length === 0 ? kalan : { ...kalan, sira: yeniSira };
  const geri: GeriYama[] = [w.sira === undefined ? { yol: ['w'], id: 'sira' } : { yol: ['w'], id: 'sira', once: w.sira }];
  return { deger: isle(deger, yeni, { ne: 'Plan sırası değişti', ayrinti: siraAdi(yeniSira, dizilecek), isler: dizilecek, geri, kilitsiz: true }, k), degisti: true };
}
const siraAdi = (sira: readonly string[], isler: readonly string[]): string => (sira.length === 0 ? 'Elle sıra kaldırıldı'
  : `${String(sira.length)} emir elle sırada; ${isler.length === 1 ? `${isler[0]!} yeniden dizilecek` : `${String(isler.length)} emir yeniden dizilecek`}`);

// Yeniden planlama isteği (3335-2): veri değişmez; istek bekleyen değişiklik olarak yazılır, dizme o emirlerin işlerini yeniden dizer
// ('*': bütün plan). Planda yeri olmayan emirlere her dizmede yer bulunur. Emirler çalışmada olmalı; plan kurulmuş olmalı.
// kilitKaldir (3600): istenen emirlerin başlamamış işlerindeki elle kilitler çalışmadan kalkar (Geri al her birini getirir) ve satır
// `kilitsiz` işaretlenir; motor o emirlerde geçici (denge) kilidi de tutmaz. Başlamış ve biten işin kilidi, istenmeyen emirler ve fason dokunulmaz.
// 4363: satır elle kilit kalksın kalkmasın her zaman `kilitsiz`dır; baştan kurma kapsamındaki yakın işleri de yeniden dizer.
const yenidenPlanlaAdi = (isler: readonly string[], kilitKaldir = false, baslamis = false): string => `${isler.includes('*') ? 'Bütün plan baştan kurulacak' : isler.length === 1 ? `${isler[0]!} yeniden planlanacak` : `${String(isler.length)} emir yeniden planlanacak`}${kilitKaldir ? '; kilitler kalkar' : ''}${baslamis ? '; başlamış işler dahil' : ''}`;
// baslamisDiz (3600, yalnız plan.baslamis-diz): istenen emirlerin başlamış (bitmemiş, fason olmayan) işleri w.durdurulan'a yazılır; motor yapılan
// kısmı geçmişte bırakır, kalan adedi aynı tezgâhta şimdiden sonraya dizer (3414-6 a). Biten ve fason iş dokunulmaz; Geri al işareti geri alır.
// 3793 (kullanıcı isteği 5): sahada süren adım (sunucunun çalışıyor dediği, bitişsiz gerçekleşen: gercek[id].sunucu) işaretlenmez; Kokpit onu
// sürdüğü yerde son sayımdan kalan süreyle bırakır, canlı da yerini değiştirmez. Yalnız sahada süren değil ama plana göre başlamış iş taşınır.
export function baslamisIsler(deger: unknown, isler: readonly string[]): string[] {
  if (!nesne(deger) || !nesne(deger.plan) || !nesne(deger.plan.ops)) return [];
  const hepsi = isler.includes('*'), secili = new Set(isler);
  const g = nesne(deger.gercek) ? deger.gercek : {};
  const sahadaSurer = (id: string) => { const a = g[id]; return nesne(a) && !!a.sunucu && a.S != null && a.C == null; };
  return Object.entries(deger.plan.ops).filter(([id, r]) => nesne(r) && !!r.act && !r.done && !r.fas && !sahadaSurer(id) && (hepsi || secili.has(String(r.job)))).map(([id]) => id);
}
export function kalkacakKilitler(deger: unknown, isler: readonly string[], baslamisDahil = false): string[] {
  if (!nesne(deger) || !nesne(deger.locks)) return [];
  const ops = nesne(deger.plan) && nesne(deger.plan.ops) ? deger.plan.ops : {};
  const hepsi = isler.includes('*'), secili = new Set(isler);
  return Object.keys(deger.locks).filter((id) => {
    const r = ops[id];
    return nesne(r) && (baslamisDahil || !r.act) && !r.done && !r.fas && (hepsi || secili.has(String(r.job)));
  });
}
export function yenidenPlanlaUygula(deger: unknown, isler: readonly string[], k: KomutKisisi, kilitKaldir = false, baslamisDiz = false): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  if (!nesne(deger.plan)) return { hata: { tur: 'cakisma', ileti: 'Henüz plan yok; önce planı kurun.' } };
  const hepsi = isler.includes('*');
  const D = nesne(deger.D) ? deger.D : {};
  const var_ = new Set(Array.isArray(D.siparisler) ? D.siparisler.flatMap((s) => (nesne(s) ? [String(s.id)] : [])) : []);
  const tekil = hepsi ? ['*'] : [...new Set(isler)];
  if (!hepsi && tekil.some((id) => !var_.has(id))) return { hata: { tur: 'dogrulama', ileti: 'Emir çalışmada yok.', alan: 'isler' } };
  const yeni = kopya(deger);
  const geri: GeriYama[] = [];
  if (kilitKaldir && nesne(yeni.locks)) {
    for (const id of kalkacakKilitler(deger, tekil, baslamisDiz)) {
      geri.push({ yol: ['locks'], id, once: (deger.locks as Nesne)[id] });
      delete (yeni.locks as Nesne)[id];
    }
  }
  // Seçilen emirler geri konur; bütün planın baştan kurulması çıkarılanı geri getirmez (5388 a).
  const geriKonan = hepsi ? null : geriKoy(deger, tekil);
  if (geriKonan !== null) { yeni.w = geriKonan.w; geri.push(geriKonan.geri); }
  const baslamis = baslamisDiz ? baslamisIsler(deger, tekil) : [];
  if (baslamis.length > 0) {
    const w = nesne(yeni.w) ? yeni.w : {};
    yeni.w = { ...w, durdurulan: { ...(nesne(w.durdurulan) ? w.durdurulan : {}), ...Object.fromEntries(baslamis.map((id) => [id, 1])) } };
    geri.push(w.durdurulan === undefined ? { yol: ['w'], id: 'durdurulan' } : { yol: ['w'], id: 'durdurulan', once: w.durdurulan });
  }
  return { deger: isle(deger, yeni, { ne: 'Yeniden planlama istendi', ayrinti: yenidenPlanlaAdi(tekil, kilitKaldir, baslamis.length > 0), isler: tekil, geri, kilitsiz: true }, k), degisti: true };
}

// Duruş (3282 2a-1): elle girilen arıza ya da bakım. Aynı tezgâh ve aralık ikinci kez eklenmez; tezgâh çalışmada olmalı; aralık ufukta ve
// şimdiden sonra bitmeli (Risk 2a S1, S6). Silme tek satırı siler; eşleşen elle satır yoksa komut uygulanamaz. Bekleyen satırı yalnız o
// tezgâhta işi olan siparişleri işaretler (3539): öteki tezgâhların işleri uygulamada yerinde kalır.
const ufukSaati = (c: Nesne): number => {
  const u = nesne(c.w) ? Math.round(Number(c.w.ufukGun)) : NaN;
  return (u >= 28 && u <= 182 ? u : 120) * 24;
};
const saatYazisi = (h: number): string => `${String(Math.floor(h / 24) + 1)}. gün ${String(Math.floor(h % 24)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
// Adım uzadı (3335-3b): w.adimEk[isId] = { ekSaat, bitis0 }. bitis0 bildirildiği andaki planlı bitiştir (plan ekseninde saat): çalışan
// adımda hedef bitiş bitis0 + ekSaat'tir, sunucunun adetten hesapladığı kalan her sayımda yenilense de ek yeniden sayılmaz. Aynı adıma yeni
// bildirim ek saati değiştirir, bitis0 ilk bildirimdeki kalır (yoksa uzamış bitişin üstüne eklenirdi). Adım planda yerleşmiş ve bitmemiş
// olmalı. bitis0 satırda saklanır (kayitliBitis): taslak yeniden oynatılırken o anki bitişten yeniden hesaplanmaz.
export const adimEkSaatYazisi = (s: number): string => `${String(s).replace('.', ',')} sa`;
export function adimUzadiUygula(deger: unknown, k: { isId: string; ekSaat: number }, kayitliBitis: number | undefined, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const ops = nesne(deger.plan) && nesne(deger.plan.ops) ? deger.plan.ops : {};
  const op = ops[k.isId];
  if (!nesne(op) || typeof op.C !== 'number') return { hata: { tur: 'dogrulama', ileti: 'Adım planda yerleşmemiş; önce plana alın.', alan: 'isId' } };
  if (op.done === 1 || op.done === true) return { hata: { tur: 'dogrulama', ileti: 'Adım bitmiş; süresi uzatılamaz.', alan: 'isId' } };
  // Fason adımın dönüşünü firma tarihi belirler (satın alma siparişi); ek saat tezgâh takvimiyle sayılır, fasonda karşılığı yoktur.
  if (op.fas === 1 || op.fas === true || (typeof op.m === 'string' && op.m.startsWith('@'))) return { hata: { tur: 'dogrulama', ileti: 'Fason adım buradan uzatılamaz; firma tarihini satın alma siparişinde güncelleyin.', alan: 'isId' } };
  const w = nesne(deger.w) ? deger.w : {};
  const eski = adimEkleri(w);
  const onceki = eski[k.isId];
  const bitis0 = onceki?.bitis0 ?? kayitliBitis ?? op.C;
  if (onceki !== undefined && onceki.ekSaat === k.ekSaat) return { deger, degisti: false };
  const yeni = kopya(deger);
  (yeni.w as Nesne | undefined) ??= {};
  (yeni.w as Nesne).adimEk = { ...eski, [k.isId]: { ekSaat: k.ekSaat, bitis0 } };
  const geri: GeriYama[] = [w.adimEk === undefined ? { yol: ['w'], id: 'adimEk' } : { yol: ['w'], id: 'adimEk', once: w.adimEk }];
  const ayrinti = `${k.isId}: +${adimEkSaatYazisi(k.ekSaat)}${onceki === undefined ? '' : ` (önce +${adimEkSaatYazisi(onceki.ekSaat)})`}`;
  return { deger: isle(deger, yeni, { ne: 'Adım uzadı', ayrinti, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
export function adimUzadiSilUygula(deger: unknown, k: { isId: string }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const w = nesne(deger.w) ? deger.w : {};
  const eski = adimEkleri(w);
  const onceki = eski[k.isId];
  if (onceki === undefined) return { deger, degisti: false };
  const { [k.isId]: _, ...kalan } = eski;
  const yeni = kopya(deger);
  (yeni.w as Nesne).adimEk = kalan;
  const geri: GeriYama[] = [{ yol: ['w'], id: 'adimEk', once: w.adimEk }];
  return { deger: isle(deger, yeni, { ne: 'Adım uzaması kaldırıldı', ayrinti: `${k.isId}: +${adimEkSaatYazisi(onceki.ekSaat)}`, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
// Adım bekliyor (3335-3c): w.adimBekle[isId] = { kadar, neden }. Adım kadar'dan (plan ekseninde saat) önce başlayamaz; motor onu işlemin
// en erken başlangıcı sayar (motor/girdi.js stKur, engine.js predBound). Adım planda yerleşmiş, başlamamış, bitmemiş ve fason olmamalı;
// kadar şimdiden sonra ve ufuk içinde olmalı. Aynı adıma yeni bildirim öncekinin yerine geçer. oynatma: taslak yeniden oynatılırken adım
// bu arada başlamış, bitmiş ya da bekleme anı geçmişse komut sessizce etkisizdir (motor da o kaydı saymaz); taslağın öteki satırları bozulmaz.
export const BEKLEME_NEDENI: Record<BeklemeNedeni, string> = { malzeme: 'malzeme yok', kisi: 'kişi yok' };
export function adimBeklerUygula(deger: unknown, k: { isId: string; kadar: number; neden: BeklemeNedeni }, kisi: KomutKisisi, oynatma = false): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const ops = nesne(deger.plan) && nesne(deger.plan.ops) ? deger.plan.ops : {};
  const op = ops[k.isId];
  const etkisiz = (ileti: string): KomutSonucu => (oynatma ? { deger, degisti: false } : { hata: { tur: 'dogrulama', ileti, alan: 'isId' } });
  if (!nesne(op) || typeof op.S !== 'number') return { hata: { tur: 'dogrulama', ileti: 'Adım planda yerleşmemiş; önce plana alın.', alan: 'isId' } };
  if (op.done === 1 || op.done === true) return etkisiz('Adım bitmiş; bekleme bildirilemez.');
  if (op.fas === 1 || op.fas === true || (typeof op.m === 'string' && op.m.startsWith('@'))) return { hata: { tur: 'dogrulama', ileti: 'Fason adımda bekleme bildirilmez; firma tarihini satın alma siparişinde güncelleyin.', alan: 'isId' } };
  const g = nesne(deger.gercek) ? deger.gercek[k.isId] : undefined;
  if (nesne(g) && g.S != null) return etkisiz("Adım başlamış; süresi uzadıysa 'adım uzadı' bildirin.");
  if (k.kadar > ufukSaati(deger)) return { hata: { tur: 'dogrulama', ileti: 'Bekleme planın ufkunun dışında bitiyor.', alan: 'kadar' } };
  const simdi = simdiSaati(deger, kisi.t);
  if (simdi === null) return { hata: { tur: 'cakisma', ileti: 'Çalışmada başlangıç günü yok; sayfada planı kurup kaydedin.' } };
  if (k.kadar <= simdi) return oynatma ? { deger, degisti: false } : { hata: { tur: 'dogrulama', ileti: 'Bekleme anı geçmişte; planı etkilemez.', alan: 'kadar' } };
  const w = nesne(deger.w) ? deger.w : {};
  const eski = adimBeklemeleri(w);
  const onceki = eski[k.isId];
  if (onceki !== undefined && onceki.kadar === k.kadar && onceki.neden === k.neden) return { deger, degisti: false };
  const yeni = kopya(deger);
  (yeni.w as Nesne | undefined) ??= {};
  (yeni.w as Nesne).adimBekle = { ...eski, [k.isId]: { kadar: k.kadar, neden: k.neden } };
  const geri: GeriYama[] = [w.adimBekle === undefined ? { yol: ['w'], id: 'adimBekle' } : { yol: ['w'], id: 'adimBekle', once: w.adimBekle }];
  const ayrinti = `${k.isId}: ${BEKLEME_NEDENI[k.neden]}, ${saatYazisi(k.kadar)}'e kadar`;
  return { deger: isle(deger, yeni, { ne: 'Adım bekliyor', ayrinti, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
export function adimBeklerSilUygula(deger: unknown, k: { isId: string }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const w = nesne(deger.w) ? deger.w : {};
  const eski = adimBeklemeleri(w);
  const onceki = eski[k.isId];
  if (onceki === undefined) return { deger, degisti: false };
  const { [k.isId]: _, ...kalan } = eski;
  const yeni = kopya(deger);
  (yeni.w as Nesne).adimBekle = kalan;
  const geri: GeriYama[] = [{ yol: ['w'], id: 'adimBekle', once: w.adimBekle }];
  return { deger: isle(deger, yeni, { ne: 'Adım beklemesi kaldırıldı', ayrinti: `${k.isId}: ${BEKLEME_NEDENI[onceki.neden]}`, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
// Elle böl (3488 c): çalışmanın elleBol'u (işlem -> [{ adet, m }], motor girdi.js ve canlıya yazma planlama-kurallar.ts aynı alanı okur).
// Adım emrin rotasında, fason değil, başlamamış ve bitmemiş olmalı; payların tezgâhı adımın uygun tezgâhlarından, adet toplamı adımın adedidir.
// Adım planda yerleşmemiş olabilir (yerleşmeyen adımı bölmek bu komutun asıl işidir). Bölünen adımın ve paylarının kilidi kalkar: pay
// tezgâhı kilidinkinden başkaysa motor payı yerleştiremezdi. Payların yeri motorundur; kişi isterse payı ayrıca taşır.
// Tek paylı kayıt elle birleştirmedir (motor adımı bölmez); imzaya o da girer.
const elleBolmeleri = (d: Nesne): Record<string, { adet: number; m: string }[]> => Object.fromEntries(Object.entries(nesne(d.elleBol) ? d.elleBol : {})
  .flatMap(([id, l]) => (Array.isArray(l) && l.length >= 1 && l.every((x) => nesne(x) && typeof x.adet === 'number' && typeof x.m === 'string')
    ? [[id, (l as { adet: number; m: string }[]).map((x) => ({ adet: x.adet, m: x.m }))] as const] : []))
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const elleBolImzasi = (d: Nesne): Record<string, string> => Object.fromEntries(Object.entries(elleBolmeleri(d)).map(([id, l]) => [id, l.map((x) => `${String(x.adet)}@${x.m}`).join(',')]));
// 3681: başlamış adım da bölünür. Çalışan kaynak (gercek.m) 1. paydır; pay ilerlemesi gercek.paylar (tezgâh -> sayılan, sunucu pay ilerlemesi),
// yoksa adımın sayılanı çalışan paydadır. Başlamış payın tezgâhı bölmede kalır, pay adedi sayılanın altına inmez (motor engine.js elleBolCoz aynı kural).
// Başlamış adımda motor sayımı tezgâh anahtarıyla paylaştırır (engine.js elleBolCoz): iki pay aynı tezgâhı seçerse sayım ikisine birden yazılır, plan eksik kurulur.
// Pencere (istemci ElleBol.tsx parcaDenetimi) aynı metni ve aynı kuralı taşır; taşıma yolu aynı gerekçeyle tasima.ts KARDES_TEZGAHI.
export const ELLE_BOL_AYNI_TEZGAH = 'Başlamış adımda iki pay aynı tezgâhı seçemez (sayım iki paya yazılır, plan eksik kurulur); başka tezgâh seçin ya da payları birleştirin.';
export interface CalisanBilgisi { m: string; paylar: Record<string, number> }
const payHaritasi = (g: Nesne): Record<string, number> => {
  const h = nesne(g.paylar) ? Object.fromEntries(Object.entries(g.paylar).flatMap(([m, n]) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? [[m, n] as const] : []))) : null;
  if (h !== null) return h;
  const n = typeof g.n === 'number' && Number.isFinite(g.n) && g.n > 0 ? g.n : 0;
  return n > 0 && typeof g.m === 'string' ? { [g.m]: n } : {};
};
export function calisanKaynak(deger: Nesne, isId: string): CalisanBilgisi | null {
  const g = nesne(deger.gercek) ? deger.gercek[isId] : undefined;
  return nesne(g) && g.S != null && g.C == null && typeof g.m === 'string' ? { m: g.m, paylar: payHaritasi(g) } : null;
}
const tezgahAdi = (deger: Nesne, m: string): string => {
  const D = nesne(deger.D) ? deger.D : {};
  const t = (Array.isArray(D.tezgahlar) ? D.tezgahlar : []).find((x): x is Nesne => nesne(x) && String(x.id) === m);
  return t === undefined ? m : String(t.kod ?? t.ad ?? m);
};
const LOTLU_ADIM_BOLUNMEZ = 'Kalite adımı kontrol lotlarına bölünmüş; planda ayrıca bölünmez.';
// paralel: rotada "paralel böl" (motor kayıt yokken adımı kendisi böler).
export function elleBolAdimi(deger: Nesne, isId: string): { adet: number; tezgahlar: string[]; calisan: CalisanBilgisi | null; paralel: boolean } | string {
  if (isId.includes('~')) return 'Adımın kendisi bölünür, payı değil.';
  const D = nesne(deger.D) ? deger.D : {};
  const emirId = emirOf(isId), k = isId.slice(emirId.length + 1);
  const s = (Array.isArray(D.siparisler) ? D.siparisler : []).find((x): x is Nesne => nesne(x) && String(x.id) === emirId);
  if (s === undefined || s.iptal === true || s.havuz === true) return 'Emir çalışmada yok ya da plan dışında.';
  const o = emirRotasi(D, emirId).find((x) => String(x.k) === k);
  if (o === undefined) return 'Adım emrin rotasında yok.';
  if (o.fason === true || (typeof o.fason === 'string' && o.fason !== '')) return 'Fason adım elle bölünmez.';
  if (nesne(D.opLotlu) && D.opLotlu[isId] !== undefined) return LOTLU_ADIM_BOLUNMEZ;
  const opAdet = nesne(D.opAdet) ? D.opAdet[isId] : undefined;
  const adet = typeof opAdet === 'number' && Number.isFinite(opAdet) ? opAdet : typeof s.adet === 'number' ? s.adet : NaN;
  if (!Number.isInteger(adet) || adet < 2) return 'Adımın adedi bölmeye yetmiyor (en az 2).';
  const g = nesne(deger.gercek) ? deger.gercek[isId] : undefined;
  if (nesne(g) && g.C != null) return 'Adım bitmiş; bölünmez.';
  const r = nesne(deger.plan) && nesne(deger.plan.ops) ? deger.plan.ops[isId] : undefined;
  if (nesne(r) && r.done && (r.act || r.bitti)) return 'Adım bitmiş; bölünmez.';
  const tezgahlar = (Array.isArray(o.tezgahlar) ? o.tezgahlar : []).flatMap((t) => (nesne(t) && t.id !== undefined ? [String(t.id)] : []));
  return { adet, tezgahlar, calisan: calisanKaynak(deger, isId), paralel: o.bol === true };
}
// Başlamış adımın bölmesi: çalışan tezgâh 1. pay, sayımı olan her payın tezgâhı listede, pay adedi sayılandan az değil. Sayılandan az adet yalnız
// kayıtlı bölmedeki değişmemiş paydır (fazla sayımdan kalan pay, kaydı tutan komut yeniden reddedilmez). Neden metni bölme penceresinde görünür.
export function baslamisBolmeNedeni(
  deger: Nesne, calisan: CalisanBilgisi, paylar: readonly { adet: number; tezgah: string }[], kayitli: readonly { adet: number; m: string }[] | undefined,
): string | null {
  const ek = ['', 'in', 'nin', 'ün', 'ün', 'in', 'nın'];
  if (paylar[0]?.tezgah !== calisan.m) return `Çalışan tezgâh (${tezgahAdi(deger, calisan.m)}) 1. pay olmalı.`;
  if (new Set(paylar.map((p) => p.tezgah)).size < paylar.length) return ELLE_BOL_AYNI_TEZGAH;
  for (const [m, n] of Object.entries(calisan.paylar)) {
    if (n > 0 && !paylar.some((p) => p.tezgah === m)) return `Başlamış payın tezgâhı (${tezgahAdi(deger, m)}) bölmede kalmalı; sayımı olan pay silinemez.`;
  }
  for (const [i, p] of paylar.entries()) {
    const sayilan = calisan.paylar[p.tezgah] ?? 0;
    const eski = kayitli?.find((x) => x.m === p.tezgah)?.adet;
    if (p.adet < sayilan && p.adet !== eski) return `Parça ${String(i + 1)}'${ek[i + 1] ?? 'in'} adedi sayılandan az (sayılan ${String(sayilan)}).`;
  }
  return null;
}
export function elleBolUygula(deger: unknown, k: { isId: string; paylar: readonly { adet: number; tezgah: string }[] }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const a = elleBolAdimi(deger, k.isId);
  if (typeof a === 'string') return { hata: { tur: 'dogrulama', ileti: a, alan: 'isId' } };
  const uygunsuz = k.paylar.find((p) => !a.tezgahlar.includes(p.tezgah));
  if (uygunsuz !== undefined) return { hata: { tur: 'dogrulama', ileti: `${uygunsuz.tezgah} bu adıma uygun değil.`, alan: 'paylar' } };
  const top = k.paylar.reduce((t, p) => t + p.adet, 0);
  if (top !== a.adet) return { hata: { tur: 'dogrulama', ileti: `Parçaların toplamı ${String(top)}; adımın adedi ${String(a.adet)}.`, alan: 'paylar' } };
  const yeniBol = k.paylar.map((p) => ({ adet: p.adet, m: p.tezgah }));
  const eskiBol = nesne(deger.elleBol) ? deger.elleBol : {};
  if (a.calisan !== null) {
    const kayitli = Array.isArray(eskiBol[k.isId]) ? (eskiBol[k.isId] as { adet: number; m: string }[]) : undefined;
    const neden = baslamisBolmeNedeni(deger, a.calisan, k.paylar, kayitli);
    if (neden !== null) return { hata: { tur: 'dogrulama', ileti: neden, alan: 'paylar' } };
  }
  const locks = nesne(deger.locks) ? deger.locks : {};
  const kilitler = Object.keys(locks).filter((id) => id === k.isId || id.startsWith(`${k.isId}~`));
  const geriKonan = geriKoy(deger, [emirOf(k.isId)]);
  if (geriKonan === null && JSON.stringify(eskiBol[k.isId]) === JSON.stringify(yeniBol) && kilitler.length === 0) return { deger, degisti: false };
  const yeni = kopya(deger);
  yeni.elleBol = { ...eskiBol, [k.isId]: yeniBol };
  const geri: GeriYama[] = [eskiBol[k.isId] === undefined ? { yol: ['elleBol'], id: k.isId } : { yol: ['elleBol'], id: k.isId, once: eskiBol[k.isId] }];
  if (geriKonan !== null) { yeni.w = geriKonan.w; geri.push(geriKonan.geri); }
  if (kilitler.length > 0 && kisi.kilitYetkisi !== true) return { hata: { tur: 'yetki', ileti: 'Kilitli adımı bölmek plan kilitleme yetkisi ister (bölme kilidi kaldırır).' } };
  if (kilitler.length > 0) {
    const l = { ...locks };
    for (const id of kilitler) { delete l[id]; geri.push({ yol: ['locks'], id, once: locks[id] }); }
    yeni.locks = l;
  }
  const ayrinti = `${k.isId}: ${String(k.paylar.length)} parça (${k.paylar.map((p) => `${p.tezgah} ${String(p.adet)}`).join(', ')})`;
  return { deger: isle(deger, yeni, { ne: 'Adım elle bölündü', ayrinti, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
// Bölmeyi kaldırmak (Birleştir'in tek pay bırakan sonucu da) adımı tek parça yapar. Rotada "paralel böl" adımında kaydı silmek motorun kendi
// bölmesine döndürürdü: orada kayıt tek paylı birleştirme olur (motor bölmez; yer motorun). Tezgâhı çalışan, yoksa plandaki ilk payınki.
const birlesikTezgah = (deger: Nesne, isId: string, a: { tezgahlar: string[]; calisan: CalisanBilgisi | null }): string | null => {
  if (a.calisan !== null) return a.calisan.m;
  const r = nesne(deger.plan) && nesne(deger.plan.ops) ? deger.plan.ops[isId] : undefined;
  const m = nesne(r) && r.m != null ? String(r.m) : null;
  return m !== null && a.tezgahlar.includes(m) ? m : a.tezgahlar[0] ?? null;
};
export function elleBolSilUygula(deger: unknown, k: { isId: string }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const eskiBol = nesne(deger.elleBol) ? deger.elleBol : {};
  const eski = eskiBol[k.isId];
  const a = elleBolAdimi(deger, k.isId);
  const m = typeof a !== 'string' && a.paralel ? birlesikTezgah(deger, k.isId, a) : null;
  const birlesik = typeof a !== 'string' && m !== null ? [{ adet: a.adet, m }] : null;
  if (birlesik === null ? eski === undefined : Array.isArray(eski) && eski.length === 1) return { deger, degisti: false };
  // 3681: başka payda sayım varsa bölme kaldırılamaz (sayım o payın tezgâhındadır); yalnız çalışan payda sayım varsa bütün adım olur.
  const calisan = calisanKaynak(deger, k.isId);
  const baska = calisan === null ? [] : Object.entries(calisan.paylar).filter(([t, n]) => t !== calisan.m && n > 0);
  if (baska.length > 0) return { hata: { tur: 'dogrulama', ileti: `Başka payda sayım var (${tezgahAdi(deger, baska[0]![0])}); bölme kaldırılamaz, kalanı birleştirin.`, alan: 'isId' } };
  const { [k.isId]: _, ...kalan } = eskiBol;
  const yeni = kopya(deger);
  yeni.elleBol = birlesik === null ? kalan : { ...kalan, [k.isId]: birlesik };
  const geri: GeriYama[] = [eski === undefined ? { yol: ['elleBol'], id: k.isId } : { yol: ['elleBol'], id: k.isId, once: eski }];
  const geriKonan = geriKoy(deger, [emirOf(k.isId)]);
  if (geriKonan !== null) { yeni.w = geriKonan.w; geri.push(geriKonan.geri); }
  // Payların kilidi de kalkar; ilk pay adımın kimliğini taşır, onun kilidi adımın kilidi olarak kalır.
  const locks = nesne(deger.locks) ? deger.locks : {};
  const paylar = Object.keys(locks).filter((id) => id.startsWith(`${k.isId}~`));
  // Kalıcı pay kilidi düşüren taslak uygulanırken plan.kilitle ister; komut anında söylenmezse bütün taslak hangi komut yüzünden durduğu
  // görünmeden 403 alırdı. Geçici kilit kayıtlı kilit sayılmaz.
  const kalici = paylar.filter((id) => { const x = locks[id]; return !(nesne(x) && x['gecici']); });
  if (kalici.length > 0 && kisi.kilitYetkisi !== true) return { hata: { tur: 'yetki', ileti: 'Kilitli payları birleştirmek plan kilitleme yetkisi ister (birleştirme pay kilidini kaldırır).' } };
  if (paylar.length > 0) {
    const l = { ...locks };
    for (const id of paylar) { delete l[id]; geri.push({ yol: ['locks'], id, once: locks[id] }); }
    yeni.locks = l;
  }
  const ne = birlesik === null ? 'Elle bölme kaldırıldı' : 'Bölünmüş adım birleştirildi';
  return { deger: isle(deger, yeni, { ne, ayrinti: k.isId, isler: [emirOf(k.isId)], geri }, kisi), degisti: true };
}
// Çalışmada adımın kayıtlı ilk bitişi (satıra yazılmak üzere); yoksa undefined.
export const adimEkBitisi = (deger: unknown, isId: string): number | undefined => (nesne(deger) && nesne(deger.w) ? adimEkleri(deger.w)[isId]?.bitis0 : undefined);

const durusAyrintisi = (m: string, bas: number, bit: number): string => `${m} · ${saatYazisi(bas)} → ${saatYazisi(bit)}`;
export function durusUygula(deger: unknown, k: { tezgah: string; bas: number; bit: number; neden: 'arıza' | 'bakım' }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const D = nesne(deger.D) ? deger.D : {};
  if (!(Array.isArray(D.tezgahlar) && D.tezgahlar.some((t) => nesne(t) && String(t.id) === k.tezgah))) return { hata: { tur: 'dogrulama', ileti: 'Tezgâh çalışmada yok.', alan: 'tezgah' } };
  if (!(k.bas < k.bit)) return { hata: { tur: 'dogrulama', ileti: 'Bitiş başlangıçtan sonra olmalı.', alan: 'bit' } };
  if (k.bit > ufukSaati(deger)) return { hata: { tur: 'dogrulama', ileti: 'Duruş planın ufkunun dışında bitiyor.', alan: 'bit' } };
  const simdi = simdiSaati(deger, kisi.t);
  if (simdi === null) return { hata: { tur: 'cakisma', ileti: 'Çalışmada başlangıç günü yok; sayfada planı kurup kaydedin.' } };
  if (k.bit <= simdi) return { hata: { tur: 'dogrulama', ileti: 'Duruş geçmişte bitiyor; planı etkilemez.', alan: 'bit' } };
  if (elleDuruslar(deger).some((x) => x.m === k.tezgah && x.from === k.bas && x.to === k.bit)) return { hata: { tur: 'dogrulama', ileti: 'Bu duruş zaten var.', alan: 'bas' } };
  const eski = Array.isArray(deger.down) ? deger.down : [];
  const yeni = kopya(deger);
  yeni.down = [...kopya(eski), { m: k.tezgah, from: k.bas, to: k.bit, neden: k.neden }].sort((a, b) => Number((a as Nesne).from) - Number((b as Nesne).from));
  const ne = k.neden === 'bakım' ? 'Bakım eklendi' : 'Arıza eklendi';
  return { deger: isle(deger, yeni, { ne, ayrinti: durusAyrintisi(k.tezgah, k.bas, k.bit), isler: durusunIsleri(deger, k.tezgah), geri: [{ yol: ['down'], once: eski }] }, kisi), degisti: true };
}
export function durusSilUygula(deger: unknown, k: { tezgah: string; bas: number; bit: number }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const eski = Array.isArray(deger.down) ? deger.down : [];
  const ayni = (x: unknown): boolean => nesne(x) && String(x.m) === k.tezgah && x.from === k.bas && x.to === k.bit;
  const i = eski.findIndex((x) => ayni(x) && !(x as Nesne).oto);
  if (i < 0) {
    const ileti = eski.some(ayni) ? 'Otomatik duruş (arıza ya da bakım planından) burada silinmez.' : 'Duruş artık yok.';
    return { hata: { tur: 'cakisma', ileti } };
  }
  const yeni = kopya(deger);
  yeni.down = kopya(eski).filter((_, j) => j !== i);
  return { deger: isle(deger, yeni, { ne: 'Duruş silindi', ayrinti: durusAyrintisi(k.tezgah, k.bas, k.bit), isler: durusunIsleri(deger, k.tezgah), geri: [{ yol: ['down'], once: eski }] }, kisi), degisti: true };
}

// Ek mesai (3282 2a-2, 3282-7 b): tezgâha gün ve vardiya açılır, operatör seçilir. Denetim ortak çalışmanın verisiyle, uygulama anında
// (oynatmada da) yeniden yapılır (Risk 2a S2): tezgâh ve vardiya çalışmada, gün geçmişte değil, aynı satır yok, haftalık bütçe aşılmıyor (S6).
// Operatör (S9): çalışmanın personelinde, tezgâhı çalıştırabilir (makineleri ya da grubu), o gün devamsız değil, ek vardiya kendi vardiyasıyla
// kesişmiyor, aynı gün ve vardiyada başka ek mesaide değil. Motor da aynı kuralla operatörü kapasiteye katar (motor/engine.js compile).
const GUNLER = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'] as const;
const saatOf = (x: unknown): number => { const [h, m] = String(x).split(':').map(Number); return (h ?? 0) + (m ?? 0) / 60; };
const gunMsOf = (b: string): number => { const [y, a, g] = b.split('-').map(Number); return Date.UTC(y ?? 0, (a ?? 1) - 1, g ?? 1); };
function takvim(D: Nesne) {
  const b = nesne(D.meta) && typeof D.meta.baslangic === 'string' ? D.meta.baslangic : '1970-01-01';
  const taban = gunMsOf(b);
  // motor parseT: sayı saattir, tarih (YYYY-MM-DD) başlangıçtan saat.
  const saatiOf = (x: unknown): number | null => typeof x === 'number' ? x : typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? (gunMsOf(x.slice(0, 10)) - taban) / 3_600_000 : null;
  const gunOf = (x: unknown): number | null => { const h = saatiOf(x); return h === null ? null : Math.floor(h / 24); };
  const tatil = new Set((Array.isArray(D.tatiller) ? D.tatiller : []).map(gunOf));
  const donem = donemSecici(D);
  const vardiyalari = (d: number): string[] => {
    if (tatil.has(d)) return [];
    const { calismaGunleri } = gununDuzeni(D, donem(d));
    const cg = nesne(calismaGunleri) ? calismaGunleri : {};
    const wd = GUNLER[(new Date(taban + d * 86_400_000).getUTCDay() + 6) % 7]!;
    return Array.isArray(cg[wd]) ? (cg[wd] as unknown[]).map(String) : [];
  };
  const vardiya = (d: number, id: string): Nesne | null => {
    const { vardiyalar } = gununDuzeni(D, donem(d));
    return (Array.isArray(vardiyalar) ? vardiyalar : []).find((v): v is Nesne => nesne(v) && String(v.id) === id) ?? null;
  };
  const pencere = (d: number, id: string): [number, number] | null => {
    const v = vardiya(d, id);
    if (v === null) return null;
    const a = d * 24 + saatOf(v.bas);
    let z = d * 24 + saatOf(v.bit);
    if (z <= a) z += 24;
    return [a, z];
  };
  // motor vardiyaNetSaat: molalar düşülür.
  const netSaat = (d: number, id: string): number => {
    const v = vardiya(d, id);
    if (v === null) return 0;
    const a = saatOf(v.bas);
    let z = saatOf(v.bit);
    if (z <= a) z += 24;
    let h = z - a;
    for (const m of Array.isArray(v.molalar) ? v.molalar : []) {
      if (!nesne(m)) continue;
      let x = saatOf(m.bas), y = saatOf(m.bit);
      if (x < a) x += 24;
      if (y <= x) y += 24;
      h -= Math.max(0, Math.min(y, z) - Math.max(x, a));
    }
    return Math.max(0, h);
  };
  // motor haftaNo: hafta pazartesi başlar.
  const haftaNo = (gun: number): number => Math.floor((gun + (new Date(taban).getUTCDay() + 6) % 7) / 7);
  const devamsiz = new Set((Array.isArray(D.devamsizlik) ? D.devamsizlik : []).flatMap((x) => (nesne(x) ? [`${String(x.personel)}@${String(gunOf(x.gun))}`] : [])));
  return { vardiyalari, pencere, netSaat, haftaNo, devamsiz, kisiVardiyasi: (d: number, p: Nesne): string => kisiVardiyasi(donem(d), p) };
}
// Operatörün o ek mesaide çalışamama nedeni; çalışabiliyorsa null. İstemci Kokpit aynı kuralı seçenek listesinde uygular (kokpit/kurallar.ts).
export function operatorSorunu(deger: unknown, e: { tezgah: string; gun: number; vardiya: string; personel: string }): string | null {
  const D = nesne(deger) && nesne(deger.D) ? deger.D : {};
  const p = (Array.isArray(D.personel) ? D.personel : []).find((x): x is Nesne => nesne(x) && String(x.id) === e.personel);
  if (!p) return 'Operatör çalışmanın personelinde yok.';
  const t = (Array.isArray(D.tezgahlar) ? D.tezgahlar : []).find((x): x is Nesne => nesne(x) && String(x.id) === e.tezgah);
  const makineler = Array.isArray(p.makineler) ? p.makineler.map(String) : [], gruplar = Array.isArray(p.gruplar) ? p.gruplar.map(String) : [];
  if (!makineler.includes(e.tezgah) && !(t && t.grup !== undefined && gruplar.includes(String(t.grup)))) return 'Operatör bu tezgâhı çalıştırmıyor.';
  const k = takvim(D);
  if (k.devamsiz.has(`${e.personel}@${String(e.gun)}`)) return 'Operatör o gün devamsız.';
  const w = k.pencere(e.gun, e.vardiya);
  if (w !== null) {
    for (const d of [e.gun - 1, e.gun]) {
      const kendi = k.kisiVardiyasi(d, p);
      if (kendi === '' || !k.vardiyalari(d).includes(kendi) || k.devamsiz.has(`${e.personel}@${String(d)}`)) continue;
      const o = k.pencere(d, kendi);
      if (o !== null && o[0] < w[1] && w[0] < o[1]) return 'Ek vardiya operatörün kendi vardiyasıyla çakışıyor.';
    }
  }
  if (ekMesailer(deger).some((x) => x.personel === e.personel && x.gun === e.gun && x.vardiya === e.vardiya)) return 'Operatör o gün ve vardiyada başka bir ek mesaide.';
  return null;
}
const MOTOR_MESAI_HAFTA = 8;
const ekMesaiAyrintisi = (m: string, gun: number, vardiya: string, personel: string | null): string =>
  `${m} · ${String(gun + 1)}. gün · ${vardiya}${personel === null ? '' : ` · operatör ${personel}`}`;
export function ekMesaiUygula(deger: unknown, k: { tezgah: string; gun: number; vardiya: string; personel: string | null }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const D = nesne(deger.D) ? deger.D : {};
  const varMi = (l: unknown, id: string) => Array.isArray(l) && l.some((x) => nesne(x) && String(x.id) === id);
  if (!varMi(D.tezgahlar, k.tezgah)) return { hata: { tur: 'dogrulama', ileti: 'Tezgâh çalışmada yok.', alan: 'tezgah' } };
  if (!duzenleri(D).some((y) => varMi(y.vardiyalar, k.vardiya))) return { hata: { tur: 'dogrulama', ileti: 'Vardiya çalışmada yok.', alan: 'vardiya' } };
  if (!varMi(gununDuzeni(D, donemSecici(D)(k.gun)).vardiyalar, k.vardiya)) return { hata: { tur: 'dogrulama', ileti: O_GUN_VARDIYA_YOK, alan: 'vardiya' } };
  if (k.tezgah.startsWith('kisi-')) return { hata: { tur: 'dogrulama', ileti: EK_MESAI_KISIYE_YOK, alan: 'tezgah' } };
  const simdi = simdiSaati(deger, kisi.t);
  if (simdi === null) return { hata: { tur: 'cakisma', ileti: 'Çalışmada başlangıç günü yok; sayfada planı kurup kaydedin.' } };
  if (k.gun < Math.floor(simdi / 24)) return { hata: { tur: 'dogrulama', ileti: 'Geçmiş güne ek mesai eklenemez.', alan: 'gun' } };
  if (k.gun * 24 >= ufukSaati(deger)) return { hata: { tur: 'dogrulama', ileti: 'Gün planın ufkunun dışında.', alan: 'gun' } };
  const l = ekMesailer(deger);
  if (l.some((x) => x.m === k.tezgah && x.gun === k.gun && x.vardiya === k.vardiya)) return { hata: { tur: 'dogrulama', ileti: 'Bu tezgâhta o gün ve vardiyada ek mesai zaten var.', alan: 'vardiya' } };
  if (normalVardiyadaMi(deger, D, k)) return { hata: { tur: 'dogrulama', ileti: NORMAL_VARDIYA, alan: 'vardiya' } };
  const t = takvim(D);
  const param = nesne(deger.param) ? deger.param : {};
  // motorla aynı okuma (girdi.js stKur): girilmemişse 8 saat, 0 sınırsız.
  const sinir = param.mesaiHafta === undefined || param.mesaiHafta === null ? MOTOR_MESAI_HAFTA : Number(param.mesaiHafta);
  if (Number.isFinite(sinir) && sinir > 0) {
    const h = t.haftaNo(k.gun);
    const kullanilan = l.filter((x) => t.haftaNo(x.gun) === h).reduce((a, x) => a + t.netSaat(x.gun, x.vardiya), 0);
    if (kullanilan + t.netSaat(k.gun, k.vardiya) > sinir + 1e-9) {
      return { hata: { tur: 'dogrulama', ileti: `Haftalık ek mesai bütçesi doldu (${String(Math.round(kullanilan * 10) / 10)} / ${String(sinir)} saat).`, alan: 'gun' } };
    }
  }
  if (k.personel !== null) {
    const sorun = operatorSorunu(deger, { tezgah: k.tezgah, gun: k.gun, vardiya: k.vardiya, personel: k.personel });
    if (sorun !== null) return { hata: { tur: 'dogrulama', ileti: sorun, alan: 'personel' } };
  }
  const eski = Array.isArray(deger.ekMesai) ? deger.ekMesai : [];
  const yeni = kopya(deger);
  yeni.ekMesai = [...kopya(eski), { m: k.tezgah, gun: k.gun, vardiya: k.vardiya, ...(k.personel === null ? {} : { personel: k.personel }) }];
  return { deger: isle(deger, yeni, { ne: 'Ek mesai eklendi', ayrinti: ekMesaiAyrintisi(k.tezgah, k.gun, k.vardiya, k.personel), isler: ['*'], geri: [{ yol: ['ekMesai'], once: eski }] }, kisi), degisti: true };
}
export function ekMesaiSilUygula(deger: unknown, k: { tezgah: string; gun: number; vardiya: string }, kisi: KomutKisisi): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  const eski = Array.isArray(deger.ekMesai) ? deger.ekMesai : [];
  const i = eski.findIndex((x) => nesne(x) && String(x.m) === k.tezgah && x.gun === k.gun && String(x.vardiya) === k.vardiya);
  if (i < 0) return { hata: { tur: 'cakisma', ileti: 'Ek mesai artık yok.' } };
  const yeni = kopya(deger);
  yeni.ekMesai = kopya(eski).filter((_, j) => j !== i);
  return { deger: isle(deger, yeni, { ne: 'Ek mesai silindi', ayrinti: ekMesaiAyrintisi(k.tezgah, k.gun, k.vardiya, null), isler: ['*'], geri: [{ yol: ['ekMesai'], once: eski }] }, kisi), degisti: true };
}

// Komutun kişinin okuyacağı adı (taslak listesi ve çatışma satırı).
export function komutAdi(k: SatirKomutu, deger: unknown = null): string {
  switch (k.tur) {
    case 'diz': return 'Plan yeniden dizildi';
    case 'tasi': return `${k.isId} → ${k.tezgah}`;
    case 'plana-al': return `${k.emirId} plana alındı (${k.tezgah})`;
    case 'plandan-cikar': return plandanCikarAdi([...new Set(k.emirler)], deger);
    case 'yon': return `${k.emirId} yönü: ${k.yon === 'plan' ? 'planınki' : k.yon === 'geri' ? 'teslimden geriye' : 'ileriye'}`;
    case 'sira': return siraAdi(k.sira, k.isler);
    case 'istasyon-sira': return `${k.isId} → ${k.tezgah} sırasında ${String(k.sira.indexOf(k.isId) + 1)}.`;
    case 'istasyon-sira-kaldir': return `${k.tezgahlar.join(', ')} elle sırası kaldırıldı`;
    case 'sabitleme-coz': return `${k.isId} sabitlemesi çözüldü`;
    case 'yeniden-planla': return yenidenPlanlaAdi([...new Set(k.isler)], k.kilitKaldir === true, k.baslamisDiz === true);
    case 'ayar': return k.ayrinti === '' ? 'Plan ayarı' : `Plan ayarı: ${k.ayrinti}`;
    case 'durus': return `${k.tezgah} ${k.neden === 'bakım' ? 'bakım' : 'arıza'}: ${saatYazisi(k.bas)} → ${saatYazisi(k.bit)}`;
    case 'durus-sil': return `${k.tezgah} duruşu silindi: ${saatYazisi(k.bas)} → ${saatYazisi(k.bit)}`;
    case 'ek-mesai': return `${k.tezgah} ek mesai: ${String(k.gun + 1)}. gün ${k.vardiya}${k.personel === null ? '' : `, operatör ${k.personel}`}`;
    case 'ek-mesai-sil': return `${k.tezgah} ek mesaisi silindi: ${String(k.gun + 1)}. gün ${k.vardiya}`;
    case 'adim-uzadi': return `${k.isId} uzadı: +${adimEkSaatYazisi(k.ekSaat)}`;
    case 'adim-uzadi-sil': return `${k.isId} uzaması kaldırıldı`;
    case 'adim-bekler': return `${k.isId} bekliyor: ${BEKLEME_NEDENI[k.neden]}, ${saatYazisi(k.kadar)}'e kadar`;
    case 'adim-bekler-sil': return `${k.isId} beklemesi kaldırıldı`;
    case 'elle-bol': return `${k.isId} ${String(k.paylar.length)} parçaya bölündü: ${k.paylar.map((p) => `${p.tezgah} ${String(p.adet)}`).join(', ')}`;
    case 'elle-bol-sil': return `${k.isId} bölmesi kaldırıldı`;
  }
}

// Taşıma ve plana alma hesapları motorun takvimiyle dışarıda yapılır (tasima.ts, plana-al.ts); kural saf kalsın diye verilir. takvim ve saha
// (5527) da motorundur (plan-girdisi.ts tasimaTakvimi, sahaBindir).
export interface TaslakHesaplari {
  tasima: Parameters<typeof isTasi>[3]; planaAlma: Parameters<typeof planaAl>[3];
  takvim: (calisma: Nesne, simdi: number) => Pick<TasimaTakvimi, 'opNo' | 'yer' | 'saatMetni' | 'tezgahAdi'>;
  saha: (calisma: Nesne, calisanlar: Nesne) => { plan: Nesne; gercek: Nesne };
}
// eksen: saat taşıyan komutun girildiği andaki planın başlangıç günü; saatleri ona göredir (Risk 2a-1 K1).
// dizilmemis (5519): satır yazılırken son dizmenin planı görünmüyordu (geri alınmıştı ya da bayattı); oynatmada da ortak çalışmanın planından hesaplanır.
// taban (5527): satır yazılırken ortak plan; o günden beri yalnız saha değiştiyse komut yeniden hesaplanmaz, saklanan sonucu (hesap) yazılır.
// adimlar (5557): satırın anahtarlarının ait olduğu rotalar. kayip: satırın operasyonu bugünkü rotada yok; yazılmaz, okurken bulunur.
export interface TaslakSatiri { komut: SatirKomutu; ne: string; t: number; eksen?: string | null; bitis0?: number; dizilmemis?: true; taban?: SatirTabani; hesap?: KomutHesabi; adimlar?: RotaKimlikleri; kayip?: string }
export const eksenliMi = (k: SatirKomutu): boolean => EKSENLI_KOMUTLAR.has(k.tur);
export const eksenOf = (c: unknown): string | null => imza(c).eksen ?? null;
export const EKSEN_DEGISTI = 'Planın başlangıç günü değişti; saat ve günler başka güne düşer. Değişikliği geri alıp yeniden girin.';

export function komutUygula(deger: unknown, k: TaslakKomutu, kisi: KomutKisisi, h: TaslakHesaplari, kayitliBitis?: number, oynatma = false, hesap?: KomutHesabi, kilitler?: KilitDurumu): KomutSonucu {
  switch (k.tur) {
    case 'tasi': {
      const { tur: _, ...g } = k;
      return hesap?.tur === 'tasi' ? isTasi(deger, g, kisi, () => ({ gecerli: true, ...hesap }), { durdur: hesap.durdur === true }) : isTasi(deger, g, kisi, h.tasima);
    }
    case 'plana-al': {
      const { tur: _, ...g } = k;
      return hesap?.tur === 'plana-al' ? planaAl(deger, g, kisi, () => ({ gecerli: true, bitis: null, ...hesap }), true) : planaAl(deger, g, kisi, h.planaAlma);
    }
    case 'ayar': return ayarUygula(deger, k.ayar, k.ayrinti, kisi);
    case 'plandan-cikar': return plandanCikarUygula(deger, k.emirler, kisi, oynatma);
    case 'yon': return yonUygula(deger, k.emirId, k.yon, kisi);
    case 'sira': return siraUygula(deger, k.sira, k.isler, kisi);
    case 'istasyon-sira': return istasyonSiraUygula(deger, k, kisi, oynatma, kilitler);
    case 'istasyon-sira-kaldir': return istasyonSiraKaldirUygula(deger, k, kisi);
    case 'sabitleme-coz': return sabitlemeCozUygula(deger, k, kisi, kilitler, oynatma);
    case 'yeniden-planla': return yenidenPlanlaUygula(deger, k.isler, kisi, k.kilitKaldir === true, k.baslamisDiz === true);
    case 'durus': return durusUygula(deger, k, kisi);
    case 'durus-sil': return durusSilUygula(deger, k, kisi);
    case 'ek-mesai': return ekMesaiUygula(deger, k, kisi);
    case 'ek-mesai-sil': return ekMesaiSilUygula(deger, k, kisi);
    case 'adim-uzadi': return adimUzadiUygula(deger, k, kayitliBitis, kisi);
    case 'adim-uzadi-sil': return adimUzadiSilUygula(deger, k, kisi);
    case 'adim-bekler': return adimBeklerUygula(deger, k, kisi, oynatma);
    case 'adim-bekler-sil': return adimBeklerSilUygula(deger, k, kisi);
    case 'elle-bol': return elleBolUygula(deger, k, kisi);
    case 'elle-bol-sil': return elleBolSilUygula(deger, k, kisi);
  }
}

export const DIZ_BAYAT = 'Plan bu arada değişti; taslağı yeniden dizin.';
export const DIZ_ESKI_VERI = 'dizmeden sonra veri değişti, plan güncel sayılmadı';
// 5527: sahada iş başlaması ortak plandaki yerleri kendiliğinden değiştirir. Taslak bununla bayatlamaz ve komutları yeniden hesaplanmaz: her
// satır yazılırken ortak planın hâlini (taban) ve taşımanın hesabını (hesap) saklar. Ölçü: taslağı önce uygulayıp sonra işi başlatmak ile önce
// işi başlatıp sonra taslağı uygulamak aynı planı verir.
// yer: ortak plandaki yerler. ozet: imzanın gerisi (kilit, ayar, kapasite...). suren: o an sahada olan işler.
export interface SatirTabani { yer: Readonly<Record<string, string>>; ozet: string; suren: readonly string[] }
// veri: hesaptaki işlerin süre, adet, tezgâh ve takvim verisinin özeti; değişen verinin hesabı kullanılmaz (Risk 5527-1).
// kural: hesabı yapan yerleştirme kuralının sürümü (HESAP_KURALI); eski kuralla bulunmuş yer saklandığı gibi kullanılmaz, yeniden hesaplanır.
export const HESAP_KURALI = 2;
export type KomutHesabi = { veri: Record<string, string>; kural: number } & (
  | { tur: 'tasi'; isler: TasimaSatiri[]; ileti: string | null; bolme?: PayBolmesi; durdur?: true }
  | { tur: 'plana-al'; isler: PlanaAlSatiri[]; ileti: string | null; kilit: string[] });
// gercek: sunucunun çalışıyor dediği adımlar. ops: ortak planda başlamış görünen işlerin yeri, bitişi ve sayımı.
export interface DizSahasi { gercek: Nesne; ops: Record<string, string> }

const opsOf = (c: unknown): Nesne => (nesne(c) && nesne(c.plan) && nesne(c.plan.ops) ? c.plan.ops : {});
const baslamisOps = (c: unknown): [string, Nesne][] => Object.entries(opsOf(c)).filter((x): x is [string, Nesne] => nesne(x[1]) && Boolean(x[1].act));
const sunucuGercegi = (c: unknown): Nesne => Object.fromEntries(Object.entries(nesne(c) && nesne(c.gercek) ? c.gercek : {}).filter(([, a]) => nesne(a) && a.sunucu));
const opHali = (r: Nesne): string => [r.m, r.S, r.C, r.adetN].map(String).join('|');
export function tabanOf(c: unknown): SatirTabani {
  const { yer, ...gerisi } = imza(c);
  return { yer, ozet: ozet(JSON.stringify(gerisi)), suren: [...new Set([...baslamisOps(c).map(([id]) => id), ...Object.keys(sunucuGercegi(c))])].sort() };
}
export const sahaOf = (c: unknown): DizSahasi => ({ gercek: sunucuGercegi(c), ops: Object.fromEntries(baslamisOps(c).map(([id, r]) => [id, opHali(r)])) });

// Hesabın okuduğu Reçete ve Rota verisi, iş başına. Adımı, emri ya da tezgâhı artık olmayan iş yazılmaz: nedenini hesapDurumu söyler.
// Saha sayımıyla değişen adet (D.opAdet) girmez.
function veriOzetleri(d: unknown, isler: readonly { isId: string; tezgah: string }[]): Record<string, string> {
  const D = nesne(d) && nesne(d.D) ? d.D : {};
  const bul = (l: unknown, alan: string, deger: string): Nesne | undefined => (Array.isArray(l) ? l : []).find((x): x is Nesne => nesne(x) && String(x[alan]) === deger);
  const ortak = JSON.stringify([D.vardiyalar, D.calismaGunleri, D.tatiller, D.donemler, D.dunkuDuzen, D.ayarlar]);
  return Object.fromEntries(isler.flatMap(({ isId, tezgah }) => {
    const emir = emirOf(isId), k = isId.slice(emir.length + 1).split('~')[0]!;
    const s = bul(D.siparisler, 'id', emir), rota = s === undefined ? undefined : bul(bul(D.urunler, 'id', String(s.urun))?.rota, 'k', k), m = bul(D.tezgahlar, 'id', tezgah);
    if (s === undefined || s.iptal === true || s.havuz === true || rota === undefined || m === undefined) return [];
    const { tezgahlar, bag: _b, ad: _a, ...adim }: Nesne = { ...rota, ...(nesne(s.adimYeri) && nesne(s.adimYeri[k]) ? s.adimYeri[k] : {}) };
    const sure = bul(tezgahlar, 'id', tezgah);
    if (sure === undefined) return [];
    return [[isId, ozet(JSON.stringify([s.adet, adim, sure.ayar, sure.cevrim, m.verim, m.vardiyalar, m.hafta, m.isiksiz, m.arizaGun, m.onarimSaat, ortak])).slice(0, 12)]];
  }));
}
const veriTutar = (d: unknown, h: KomutHesabi): boolean => Object.entries(veriOzetleri(d, h.isler)).every(([id, x]) => h.veri[id] === undefined || h.veri[id] === x);
const ayniHesap = (a: KomutHesabi | undefined, b: KomutHesabi | undefined): boolean => esit(a?.isler, b?.isler) && esit(a?.tur === 'tasi' ? a.bolme : null, b?.tur === 'tasi' ? b.bolme : null);

// İmza, verilen çalışmalardan birinde başlamış görünen işlerin yeri olmadan.
export function sahasiz(i: TaslakImzasi, ...calismalar: unknown[]): TaslakImzasi {
  const saha = new Set(calismalar.flatMap((c) => baslamisOps(c).map(([id]) => id)));
  return { ...i, yer: Object.fromEntries(Object.entries(i.yer).filter(([id]) => !saha.has(id))) };
}

// Taban yazıldıktan sonra yeri değişen işler; o gün ya da bugün sahada olan sayılmaz.
function yerFarki(t: SatirTabani, simdi: SatirTabani): string[] {
  if (t.yer === simdi.yer) return [];
  const saha = new Set([...t.suren, ...simdi.suren]);
  return [...new Set([...Object.keys(t.yer), ...Object.keys(simdi.yer)])].filter((id) => t.yer[id] !== simdi.yer[id] && !saha.has(id));
}
const ayniTaban = (t: SatirTabani, simdi: SatirTabani): boolean => t.ozet === simdi.ozet && yerFarki(t, simdi).length === 0;
const isAdi = (c: unknown, id: string): string => {
  const D = nesne(c) && nesne(c.D) ? c.D : {}, emir = emirOf(id);
  const s = (Array.isArray(D.siparisler) ? D.siparisler : []).find((x): x is Nesne => nesne(x) && String(x.id) === emir);
  return `${typeof s?.ad === 'string' && s.ad !== '' ? s.ad : emir} OP ${id.slice(emir.length + 1)}`;
};
const bayatIletisi = (c: unknown, degisen: readonly string[]): string => (degisen.length === 0 ? DIZ_BAYAT
  : `Plan bu arada değişti: ${isAdi(c, degisen[0]!)}${degisen.length === 1 ? '' : ` ve ${String(degisen.length - 1)} iş`} başka yere geçti; taslağı yeniden dizin.`);

// Satır yazılırken görülen plan. taban null: bugünkü saha görünür. Sonradan başlayan iş o günkü yerinde ve başlamamış, o gün sahada olan
// (bu arada bitmiş ya da durmuş olsa da) başlamış görünür.
function gorunenPlan(p: GorulenPlan, taban: SatirTabani | null, c: unknown): GorulenPlan {
  const ops = { ...p.ops }, bugun = new Map(baslamisOps(c));
  let degisti = false;
  for (const id of new Set([...bugun.keys(), ...(taban?.suren ?? [])])) {
    const r = ops[id]; if (!nesne(r)) continue;
    const gorur = taban === null || taban.suren.includes(id), b = bugun.get(id);
    if (gorur === Boolean(r.act)) continue;
    degisti = true;
    if (gorur && b !== undefined) { ops[id] = sahadanAl(r, b); continue; }
    const { act: _a, pin: _p, adetN: _n, ...o } = r, y = taban!.yer[id];
    ops[id] = { ...o, ...(y === undefined ? {} : { m: y.slice(0, y.lastIndexOf('|')), S: Number(y.slice(y.lastIndexOf('|') + 1)) }), ...(gorur ? { act: 1, pin: 1 } : {}) };
  }
  return degisti ? { ops, fail: p.fail } : p;
}
// Kayda yazılmış başlamanın alanları (motor/girdi.js calisanBirlestir ile aynı küme).
function sahadanAl(r: Nesne, bugun: Nesne): Nesne {
  const { m, S, Su, C, act, pin, adetN } = bugun, C1 = Number(C);
  return { ...r, m, S, Su, C, act, pin, adetN, lot1: Math.min(C1, Math.max(Number(Su ?? S), Number(r.lot1 ?? Su ?? S))) };
}
// Dizilen plan, dizmeden bu yana sahada değişen işlerle. Çalışanı motor işler; kayda yazıldıktan sonra duran ya da biten işin yazılı yeri
// ortak plandan alınır.
function sahayiIsle(deger: unknown, saha: DizSahasi, c: unknown, h: TaslakHesaplari): unknown {
  if (!nesne(deger) || !nesne(deger.plan)) return deger;
  const calisan = sunucuGercegi(c);
  let y: Nesne = deger;
  const duran = baslamisOps(c).filter(([id, r]) => calisan[id] === undefined && saha.ops[id] !== opHali(r) && nesne(opsOf(deger)[id]));
  if (duran.length > 0) {
    const ops = { ...opsOf(deger) };
    for (const [id, r] of duran) ops[id] = sahadanAl(ops[id] as Nesne, r);
    y = { ...y, plan: { ...deger.plan, ops } };
  }
  if (Object.entries(calisan).every(([id, a]) => esit(a, saha.gercek[id]))) return y;
  const gorulen = Object.fromEntries(Object.entries(nesne(deger.gercek) ? deger.gercek : {}).flatMap(([id, a]) => (calisan[id] === undefined ? [[id, a]] : saha.gercek[id] === undefined ? [] : [[id, saha.gercek[id]]])));
  const calisanlar = Object.fromEntries(Object.entries(calisan).map(([id, a]) => { const { sunucu: _s, planC: _p, ...kalan } = a as Nesne; return [id, kalan]; }));
  return { ...y, ...h.saha({ ...y, gercek: gorulen }, calisanlar) };
}

// Sahada başlamış işin yeri; taslakta durdurulup kalanı taşınan iş başlamış sayılmaz.
function sahadakiYer(deger: Nesne, isId: string): Nesne | null {
  const r = opsOf(deger)[isId], a = sunucuGercegi(deger)[isId], w = nesne(deger.w) ? deger.w : {};
  const basladi = nesne(a) || (nesne(r) && Boolean(r.act) && !(nesne(w.durdurulan) && w.durdurulan[isId]));
  return basladi ? (nesne(r) ? r : a as Nesne) : null;
}
const baslamisTasima = (deger: Nesne, isId: string, y: Nesne, t: ReturnType<TaslakHesaplari['takvim']>): string => `${isAdi(deger, isId)} sahada başladı (${t.tezgahAdi(String(y.m))}, ${t.saatMetni(Number(y.S))}); bu taşımanın hükmü kalmadı.`;
const bitmisTasima = (deger: Nesne, isId: string): string => `${isAdi(deger, isId)} sahada bitti; bu değişikliğin hükmü kalmadı.`;
function hukmuKalmadi(deger: unknown, isId: string, simdi: number, h: TaslakHesaplari, biten: ReadonlySet<string>): string | null {
  if (!nesne(deger)) return null;
  if (biten.has(isId) || biten.has(emirOf(isId))) return bitmisTasima(deger, isId);
  const y = sahadakiYer(deger, isId);
  return y === null ? null : baslamisTasima(deger, isId, y, h.takvim(deger, simdi));
}

function emrinIsleri(deger: Nesne, emirId: string): string[] {
  const D = nesne(deger.D) ? deger.D : {};
  const bul = (l: unknown, id: unknown): Nesne | undefined => (Array.isArray(l) ? l : []).find((x): x is Nesne => nesne(x) && String(x.id) === String(id));
  const s = bul(D.siparisler, emirId), rota = s === undefined ? undefined : bul(D.urunler, s.urun)?.rota;
  return (Array.isArray(rota) ? rota : []).filter(nesne).map((x) => `${emirId}.${String(x.k)}`);
}

// Plana alma yazıldıktan sonra sahada başlayan ya da biten operasyon varsa seçilen yerin hükmü kalmaz. Emir yine planda kalır: önündeki
// "plandan çıkar" satırı kalkmasa sonraki dizme emrin kalan operasyonlarını plandan düşürürdü.
function plandaBirak(deger: unknown, emirId: string, hesap: KomutHesabi | undefined, simdi: number, h: TaslakHesaplari, biten: ReadonlySet<string>, kisi: KomutKisisi): { deger: Nesne; uyari: string } | null {
  if (!nesne(deger) || hesap?.tur !== 'plana-al') return null;
  const bitti = (id: string): boolean => biten.has(id) || biten.has(emirId);
  const ilk = hesap.isler.find((x) => bitti(x.isId) || sahadakiYer(deger, x.isId) !== null);
  if (ilk === undefined) return null;
  // Hesap fasonda ya da ufukta durur, arkasındaki operasyonları taşımaz: emrin bitip bitmediği rotasından okunur.
  if (hesap.isler.every((x) => bitti(x.isId)) && emrinIsleri(deger, emirId).every(bitti)) return { deger, uyari: bitmisTasima(deger, ilk.isId) };
  const y = sahadakiYer(deger, ilk.isId), t = h.takvim(deger, simdi);
  const olay = y === null ? 'sahada bitti' : `sahada başladı (${t.tezgahAdi(String(y.m))}, ${t.saatMetni(Number(y.S))})`;
  const geriKonan = geriKoy(deger, [emirId]), yeni = structuredClone(deger);
  if (geriKonan !== null) yeni.w = geriKonan.w;
  return {
    deger: isle(deger, yeni, { ne: 'Emir planda bırakıldı', ayrinti: emirId, isler: [emirId], geri: geriKonan === null ? [] : [geriKonan.geri] }, kisi),
    uyari: `${isAdi(deger, ilk.isId)} ${olay}; plana alırken seçilen yer kullanılmadı, kalan operasyonların yerini plan bulur.`,
  };
}

// Saklanan hesap o günkü denetimin sonucudur; bu arada geçersiz kaldıysa satır nedenini söyler. Yeri yine yazılır: taslağın öteki satırları
// kımıldamaz, Uygula hatalı satırı adıyla reddeder. Sahadaki iş durdurulamaz: başladıysa, bittiyse ya da saati geçtiyse uyarıdır.
function hesapDurumu(deger: Nesne, hesap: KomutHesabi, isId: string, simdi: number, t: ReturnType<TaslakHesaplari['takvim']>, biten: ReadonlySet<string>): { hata?: string; uyari?: string } {
  if (biten.has(isId) || biten.has(emirOf(isId))) return { uyari: bitmisTasima(deger, isId) };
  const kilitlenen = hesap.tur === 'tasi' ? hesap.isler.filter((x) => x.tur !== 'kayan') : hesap.isler.filter((x) => hesap.kilit.includes(x.isId));
  const D = nesne(deger.D) ? deger.D : {}, emirler = Array.isArray(D.siparisler) ? D.siparisler : [];
  const sahada = (id: string): boolean => { const o = opsOf(deger)[id]; return nesne(sunucuGercegi(deger)[id]) || (nesne(o) && Boolean(o.act)); };
  for (const x of kilitlenen) {
    if (biten.has(x.isId)) continue;
    if (t.opNo[x.isId] === undefined) {
      const s = emirler.find((e): e is Nesne => nesne(e) && String(e.id) === emirOf(x.isId));
      const neden = s?.iptal === true ? 'emir iptal edilmiş' : s?.havuz === true ? 'emir plan dışına alınmış' : 'adım artık emrin planında yok (emir kapanmış, partilere dağıtılmış ya da rotası değişmiş)';
      return { hata: `${isAdi(deger, x.isId)}: ${neden}.` };
    }
    const fason = nesne(opsOf(deger)[x.isId]) && Boolean((opsOf(deger)[x.isId] as Nesne).fas);
    // Sonraki bir satır bu kilidi kaldırdı ya da başka tezgâha yazdıysa (elle bölme, sıraya alma) yer artık bu satırın değildir.
    const yazili = nesne(deger.locks) ? deger.locks[x.isId] : undefined;
    if (!nesne(yazili) || String(yazili.m) !== x.tezgah) continue;
    if (!fason && !sahada(x.isId) && t.yer(x.isId, x.tezgah, x.S) === null) return { hata: `${isAdi(deger, x.isId)}: ${t.tezgahAdi(x.tezgah)} artık kullanımda değil ya da bu adıma uygun değil.` };
  }
  const sahadaki = sahadakiYer(deger, isId), basladi = sahadaki !== null;
  if (sahadaki !== null && hesap.tur === 'tasi') return { uyari: baslamisTasima(deger, isId, sahadaki, t) };
  const kilit = nesne(deger.locks) ? deger.locks[isId] : undefined;
  if (!basladi && nesne(kilit) && typeof kilit.S === 'number' && kilit.S < simdi - 1e-9) return { uyari: `${isAdi(deger, isId)}: verdiğiniz saat geçti, iş şu an çalışmıyor; plan onu bu saatte gösterir.` };
  return {};
}

// Komutlar sırayla oynatılır; uygulanamayan komut atlanır, nedeni satırın sırasında döner (görünüm onu "artık uygulanamıyor" diye gösterir).
// Dizme yalnız hesaplandığı yerde (aynı imza, aynı sıra) uygulanır.
// Saat taşıyan komut girildiği eksenden başka bir eksene oynatılmaz: göreli saat başka güne düşerdi (Risk 2a-1 K1). Ekseni yazılmamış satır
// denetlenmez. biten: sahada biten adımların ve emirlerin kimliği.
type OynananSatir = Pick<TaslakSatiri, 'komut' | 'eksen' | 'bitis0' | 'dizilmemis' | 'taban' | 'hesap' | 'kayip'>;
export function oynat(c: unknown, l: readonly OynananSatir[], kisi: KomutKisisi, h: TaslakHesaplari, biten: ReadonlySet<string> = new Set()): Oynatma {
  let deger = c, gorulen: GorulenPlan | null = null, saha: DizSahasi | null = null;
  let kapsanan: string[] = [];
  let kilitler = kilitDurumu(c);
  const tabanDataVer = dataVerOf(c);
  const eksen = eksenOf(c), simdi = tabanOf(c);
  const uyarilar: (string | null)[] = l.map(() => null);
  const hesaplar: (KomutHesabi | undefined)[] = l.map(() => undefined);
  const ayni = l.map((s) => s.taban !== undefined && (s.eksen === undefined || s.eksen === eksen) && ayniTaban(s.taban, simdi));
  const kayitli: number[] = [];
  // Saklanan hesap önündeki satırların yazdığı yerlere dayanır: öndeki bir satır yeniden hesaplanıp başka yere yazıldıysa kullanılmaz (Risk 5527-4).
  let saglam = true;
  const hatalar = l.map((s, i) => {
    const once = deger, hata = satiriOynat(s, i);
    if (s.komut.tur !== 'diz') kilitler = kilitleriIsle(kilitler, once, deger, i, s.komut.tur === 'tasi' ? s.komut.isId : null);
    return hata;
  });
  function satiriOynat(s: OynananSatir, i: number): string | null {
    if (s.kayip !== undefined) { saglam = false; return s.kayip; }
    const k = s.komut, taban = ayni[i] ? s.taban! : null;
    const gorunen = s.dizilmemis ? gorulenOf(c) : gorulen, ortulen = s.dizilmemis ? [] : kapsanan;
    if (k.tur === 'diz') {
      const degisen = s.taban === undefined ? [] : yerFarki(s.taban, simdi);
      const gecerli = (yazi: (x: string) => string): boolean => k.onceki.n === i && degisen.length === 0 && k.onceki.imza === yazi(dizImzasi(deger, s.taban === undefined ? c : null));
      if (k.plan === null) {
        // Planı düşmüş (sonraki dizmenin örttüğü) dizme yalnız kaydırdığı kilitleri yazar (3538 b); bayatlığı sorulmaz. Hesaplandığı yer
        // duruyorsa sonraki komutlar onun planını görür, sonraki dizme onun kapsadığı bekleyenleri de kapsar.
        if (k.gorulen !== undefined && gecerli(ozet)) {
          gorulen = gorulenAl(gorunenPlan(gorunen ?? gorulenOf(deger), s.taban ?? null, c), k.gorulen);
          kapsanan = [...ortulen, ...kapsananlar(deger, k.isler)];
        }
        deger = dizKilidiniAl(deger, k).deger;
        return null;
      }
      if (!gecerli((x) => x)) return bayatIletisi(c, degisen);
      const r = dizUygula(bekleyensiz(deger, ortulen), k, kisi, tabanDataVer);
      if ('hata' in r) return r.hata.ileti;
      deger = r.deger; gorulen = null; kapsanan = []; saha = k.saha ?? null;
      return null;
    }
    if (eksenliMi(k) && s.eksen !== undefined && s.eksen !== eksen) return EKSEN_DEGISTI;
    let hesap = taban === null || !saglam || s.hesap === undefined || !veriTutar(deger, s.hesap) ? undefined : s.hesap;
    if (hesap !== undefined) kayitli.push(i);
    // Sahada başlamış ya da bitmiş işin taşıması saklanan hesabı kullanılamasa da hata değildir: bir şey yazmaz, hükmünün kalmadığı söylenir.
    const hukumsuz = (): string | null => {
      uyarilar[i] = k.tur === 'tasi' ? hukmuKalmadi(deger, k.isId, nesne(deger) ? simdiSaati(deger, kisi.t) ?? 0 : 0, h, biten) : null;
      if (uyarilar[i] !== null) saglam = false;
      return uyarilar[i];
    };
    // Taşıma yazıldıktan sonra başlayan iş yeniden hesaplanmaz: hesap onu, kişinin istemediği hâlde, durdurup kalanını taşırdı.
    if (hesap === undefined && k.tur === 'tasi' && s.taban?.suren.includes(k.isId) === false && hukumsuz() !== null) return null;
    const birakilan = hesap === undefined && k.tur === 'plana-al' ? plandaBirak(deger, k.emirId, s.hesap, nesne(deger) ? simdiSaati(deger, kisi.t) ?? 0 : 0, h, biten, kisi) : null;
    if (birakilan !== null) { deger = birakilan.deger; uyarilar[i] = birakilan.uyari; saglam = false; return null; }
    const r = gorulendeUygula(deger, gorunenPlan(gorunen ?? gorulenOf(deger), taban, c), taban, k, kisi, hesaplayan(h, (x) => { hesap = x; }), s.bitis0, true, hesap, kilitler);
    if ('hata' in r) hesap = undefined;
    if (!ayniHesap(hesap, s.hesap)) saglam = false;
    if ('hata' in r) return hukumsuz() === null ? r.hata.ileti : null;
    hesaplar[i] = hesap;
    deger = r.deger;
    if (r.uyari !== undefined) uyarilar[i] = r.uyari;
    return null;
  }
  if (saha !== null) deger = sahayiIsle(deger, saha, c, h);
  if (kayitli.length > 0 && nesne(deger)) {
    const an = simdiSaati(deger, kisi.t) ?? 0, t = h.takvim(deger, an);
    for (const i of kayitli) {
      const k = l[i]!.komut, hesap = l[i]!.hesap!;
      if (k.tur === 'diz') continue;
      const isId = k.tur === 'tasi' ? k.isId : hesap.tur === 'plana-al' ? hesap.kilit[0] : undefined;
      if (hatalar[i] !== null || isId === undefined) continue;
      const d = hesapDurumu(deger, hesap, isId, an, t, biten);
      hatalar[i] = d.hata ?? null;
      // Aynı iş sonra bir daha taşındıysa uyarıyı yalnız son satır taşır.
      const son = l.findLastIndex((x) => x.komut.tur === 'tasi' && x.komut.isId === isId);
      if (d.uyari !== undefined && son <= i) uyarilar[i] = d.uyari;
    }
  }
  const son = l.findLastIndex((s) => s.komut.tur === 'diz'), sonDizme = l[son]?.komut;
  return { deger, hatalar, uyarilar, gorulen, dizilmemis: sonDizme?.tur === 'diz' && (sonDizme.plan === null || hatalar[son] !== null), hesaplar, ayni, kilitler };
}
// Taşımanın ve plana almanın hesabını satırda saklanacak biçimiyle verir.
export const hesaplayan = (h: TaslakHesaplari, al: (x: KomutHesabi) => void): TaslakHesaplari => ({
  ...h,
  tasima: (d, simdi, g) => {
    const s = h.tasima(d, simdi, g), r = opsOf(d)[g.isId];
    if (s.gecerli) al({ tur: 'tasi', kural: HESAP_KURALI, veri: veriOzetleri(d, s.isler), isler: s.isler, ileti: s.ileti, ...(s.bolme === undefined ? {} : { bolme: s.bolme }), ...(nesne(r) && surenIs(r) ? { durdur: true as const } : {}) });
    return s;
  },
  planaAlma: (d, simdi, g) => { const s = h.planaAlma(d, simdi, g); if (s.gecerli) al({ tur: 'plana-al', kural: HESAP_KURALI, veri: veriOzetleri(d, s.isler), isler: s.isler, ileti: s.ileti, kilit: s.kilit }); return s; },
});
// Yeniden hesaplanan satır, kişi o hâli görüp devam edince (yeni komut, dizme, seçim) bugünkü ortak plana göre saklanır. Hükmü kalmamış taşıma
// ve plana alma olduğu gibi durur: işin sonradan başladığı eski tabanından ve hesabından bilinir.
export function tazele<T extends TaslakSatiri>(c: unknown, l: readonly T[], o: Oynatma): T[] {
  const taban = tabanOf(c), eksen = eksenOf(c);
  return l.map((s, i) => {
    if (s.komut.tur === 'diz' || (o.ayni[i] && ayniHesap(o.hesaplar[i], s.hesap)) || o.hatalar[i] !== null || ((s.komut.tur === 'tasi' || s.komut.tur === 'plana-al') && o.hesaplar[i] === undefined)) return s;
    const { hesap: _, ...kalan } = s, hesap = o.hesaplar[i];
    return { ...kalan, taban, ...(eksenliMi(s.komut) ? { eksen } : {}), ...(hesap === undefined ? {} : { hesap }) } as T;
  });
}

// 5519: komut kişinin gördüğü (son dizmenin) plandan hesaplanmıştır; o dizmenin planı sonradan düşünce komut dizilmemiş plandan yeniden
// hesaplanıyor, kilidi başka saate yazılıyor ve sonraki dizme bayatlıyordu. Düşen planın yalnız işlerin yerine yaptığı fark saklanır.
export interface GorulenPlan { ops: Nesne; fail: unknown[] }
// ops: işin değişen alanları; plandan kalkan iş null, kalkan alan null. fail yalnız değiştiyse yazılır.
export interface GorulenFark { ops: Record<string, Nesne | null>; fail?: unknown[] }
export interface Oynatma { deger: unknown; hatalar: (string | null)[]; uyarilar: (string | null)[]; gorulen: GorulenPlan | null; dizilmemis: boolean; hesaplar: (KomutHesabi | undefined)[]; ayni: boolean[]; kilitler: KilitDurumu }
// dizilmemis: taslakta dizme var ama sonuncunun planı görünümde değil; bundan sonra yazılan satır bu işareti taşır.
const ozet = (x: string): string => createHash('sha256').update(x).digest('hex');
// Komut hesabına girmeyen, yalnız gösterilen alanlar.
const GOSTERIM_ALANLARI = new Set(['why', 'sl', 'famHit', 'su', 'Su', 'run']);
const gorulenOf = (deger: unknown): GorulenPlan => {
  const p = nesne(deger) && nesne(deger.plan) ? deger.plan : {};
  return { ops: nesne(p.ops) ? p.ops : {}, fail: Array.isArray(p.fail) ? p.fail : [] };
};
const esit = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
function gorulenFarki(once: GorulenPlan, sonra: GorulenPlan): GorulenFark {
  const ops: GorulenFark['ops'] = {};
  for (const id of new Set([...Object.keys(once.ops), ...Object.keys(sonra.ops)])) {
    const a = once.ops[id], b = sonra.ops[id];
    if (!nesne(b)) { if (nesne(a)) ops[id] = null; continue; }
    const a1 = nesne(a) ? a : {};
    const fark = Object.fromEntries([...new Set([...Object.keys(a1), ...Object.keys(b)])].filter((x) => !GOSTERIM_ALANLARI.has(x) && !esit(a1[x] ?? null, b[x] ?? null)).map((x) => [x, b[x] ?? null]));
    if (Object.keys(fark).length > 0) ops[id] = fark;
  }
  return { ops, ...(esit(once.fail, sonra.fail) ? {} : { fail: sonra.fail }) };
}
function gorulenAl(g: GorulenPlan, f: GorulenFark): GorulenPlan {
  const ops = { ...g.ops };
  for (const [id, x] of Object.entries(f.ops)) {
    if (x === null) { delete ops[id]; continue; }
    const once = ops[id];
    ops[id] = { ...(nesne(once) ? once : {}), ...x };
  }
  return { ops, fail: f.fail ?? g.fail };
}
// Hesap kişinin gördüğü plan ve sahayla yapılır; dönen değerin planı ve gerçekleşenleri görünümünkidir.
function gorulendeUygula(deger: unknown, g: GorulenPlan, taban: SatirTabani | null, k: TaslakKomutu, kisi: KomutKisisi, h: TaslakHesaplari, kayitliBitis?: number, oynatma = false, hesap?: KomutHesabi, kilitler?: KilitDurumu): KomutSonucu {
  const uygula = (d: unknown): KomutSonucu => komutUygula(d, k, kisi, h, kayitliBitis, oynatma, hesap, kilitler);
  if (!nesne(deger) || !nesne(deger.plan)) return uygula(deger);
  const gercek = nesne(deger.gercek) ? deger.gercek : {};
  const sonraki = taban === null ? [] : Object.keys(sunucuGercegi(deger)).filter((id) => !taban.suren.includes(id));
  if (g.ops === deger.plan.ops && sonraki.length === 0) return uygula(deger);
  const r = uygula({ ...deger, plan: { ...deger.plan, ...g }, ...(sonraki.length === 0 ? {} : { gercek: Object.fromEntries(Object.entries(gercek).filter(([id]) => !sonraki.includes(id))) }) });
  if ('hata' in r) return r;
  return { ...r, deger: r.degisti ? { ...r.deger, plan: deger.plan, gercek: deger.gercek } : deger };
}
const bekleyenler = (deger: unknown): unknown[] => (nesne(deger) && Array.isArray(deger.bekleyen) ? deger.bekleyen : []);
const kapsar = (isler: readonly string[], b: unknown): boolean => isler.includes('*') || (nesne(b) && Array.isArray(b.isler) && b.isler.every((x) => isler.includes(String(x))));
const kapsananlar = (deger: unknown, isler: readonly string[]): string[] => bekleyenler(deger).flatMap((b) => (nesne(b) && typeof b.id === 'string' && kapsar(isler, b) ? [b.id] : []));
const bekleyensiz = (deger: unknown, idler: readonly string[]): unknown =>
  (idler.length === 0 || !nesne(deger) ? deger : { ...deger, bekleyen: bekleyenler(deger).filter((b) => !(nesne(b) && typeof b.id === 'string' && idler.includes(b.id))) });

export function yedeksiz<T extends { komut: SatirKomutu }>(l: readonly T[]): T[] {
  return l.map((s) => {
    if (s.komut.tur !== 'diz' || s.komut.yedek === undefined) return s;
    const { yedek: _, ...komut } = s.komut;
    return { ...s, komut };
  });
}
// Geri al sonrası sondaki satır yedeği duran dizmeyse planı geri konur. Geçerliliğini oynat söyler: hesaplandığı yer değiştiyse yedek konmaz,
// plan bugünkü gibi eksik kalır ve yeniden dizilir.
export function yedegiKoy(c: unknown, l: TaslakSatiri[], kisi: KomutKisisi, h: TaslakHesaplari, biten?: ReadonlySet<string>): TaslakSatiri[] {
  const s = l.at(-1);
  if (s?.komut.tur !== 'diz' || s.komut.plan !== null || s.komut.yedek === undefined) return l;
  const { yedek, gorulen: _, ...kalan } = s.komut;
  const y = [...l.slice(0, -1), { ...s, komut: { ...kalan, ...yedek } }];
  return oynat(c, y, kisi, h, biten).hatalar.at(-1) === null ? y : l;
}

// Yalnız son dizme planı taşır (boyut). Yeni dizmeden önceki satırlar: geçerli dizmenin planı yedeğe düşer, yerine farkı kalır; bayatın farkı ve
// yedeği yazılmaz, daha eski yedek düşer.
export function planiDusur(c: unknown, l: readonly TaslakSatiri[], kisi: KomutKisisi, h: TaslakHesaplari): TaslakSatiri[] {
  return yedeksiz(l).map((s, i) => {
    const k = s.komut;
    if (k.tur !== 'diz' || k.plan === null) return s;
    const o = oynat(c, l.slice(0, i), kisi, h), imzasi = dizImzasi(o.deger, s.taban === undefined ? c : null);
    const { gorulen: _, saha, ...sade } = k;
    if (k.onceki.n !== i || k.onceki.imza !== imzasi || (s.taban !== undefined && yerFarki(s.taban, tabanOf(c)).length > 0)) return { ...s, komut: { ...sade, plan: null } };
    const gorulen = gorulenFarki(gorunenPlan(s.dizilmemis ? gorulenOf(c) : o.gorulen ?? gorulenOf(o.deger), s.taban ?? null, c), gorulenOf({ plan: k.plan }));
    return { ...s, komut: { ...sade, plan: null, onceki: { ...k.onceki, imza: ozet(imzasi) }, gorulen, yedek: { plan: k.plan, onceki: k.onceki, ...(saha === undefined ? {} : { saha }) } } };
  });
}

// Dizme imzası: işlerin yeri ortak çalışmadan (başkasının yeniden dizmesi), kilit, yön, plan ayarı ve elle girilen kapasite görünümden
// (kişinin ve başkasının kararları; Risk 2a S5). taban null: yerler satırın tabanındadır (5527). Yer görünümden alınmaz: kişinin önceki dizmesinin planı düştüğünde (yalnız son dizme plan taşır) sonraki bayatlamasın.
export const dizImzasi = (gorunum: unknown, taban: unknown): string => {
  const g = imza(gorunum);
  return JSON.stringify([imza(taban).yer, g.kilit, g.ayar, g.yon ?? {}, g.kapasite ?? {}, g.mesai ?? {}, ...(Object.keys(g.adimEk ?? {}).length > 0 ? [g.adimEk] : []), ...(Object.keys(g.adimBekle ?? {}).length > 0 ? [{ bekle: g.adimBekle }] : []), ...(Object.keys(g.elleBol ?? {}).length > 0 ? [{ bol: g.elleBol }] : []), ...(Object.keys(g.istSira ?? {}).length > 0 ? [{ istSira: g.istSira }] : []), ...(Object.keys(g.cikarilan ?? {}).length > 0 ? [{ cikarilan: g.cikarilan }] : [])]);
};
export const dataVerOf = (c: unknown): number => (nesne(c) && typeof c.dataVer === 'number' ? c.dataVer : 0);

// 3538 b: süren iş uzayıp elle kilitli işin üstüne binince motor kilitli işi arkasına kaydırır (nedeni 'kilit-kaydi', o: kilidin eski
// saati); dizilen plan yazılırken kilit de yeni saate taşınır (istemcide tipler.ts kilitKaydiniAl). Kilit bu arada değiştiyse (saati ya da
// tezgâhı başka, kalkmış, geçici) dokunulmaz.
export type KilitKaydi = Record<string, { m: unknown; S: number; o: number }>;
export function kilitKaydi(ops: unknown): KilitKaydi {
  const y: KilitKaydi = {};
  if (!nesne(ops)) return y;
  for (const [id, r] of Object.entries(ops)) {
    const w = nesne(r) && nesne(r.why) ? r.why : null;
    if (nesne(r) && w !== null && w.t === 'kilit-kaydi' && typeof r.S === 'number' && typeof w.o === 'number') y[id] = { m: r.m, S: r.S, o: w.o };
  }
  return y;
}
export function kilitKaydiniAl(locks: Nesne, kayit: KilitKaydi): number {
  let n = 0;
  for (const [id, x] of Object.entries(kayit)) {
    const lk = locks[id];
    if (!nesne(lk) || lk.gecici || lk.m !== x.m || typeof lk.S !== 'number' || Math.abs(lk.S - x.o) > 1e-6) continue;
    locks[id] = { ...lk, S: x.S };
    n++;
  }
  return n;
}

function dizKilidiniAl(deger: unknown, k: DizKomutu): { deger: unknown; degisti: boolean } {
  if (!nesne(deger) || !nesne(deger.locks) || k.kilit === undefined || Object.keys(k.kilit).length === 0) return { deger, degisti: false };
  const yeni = kopya(deger) as Nesne & { locks: Nesne };
  return kilitKaydiniAl(yeni.locks, k.kilit) > 0 ? { deger: yeni, degisti: true } : { deger, degisti: false };
}

// Dizilen planı görünüme işler (istemci motor/coz.ts uygulananiAl ve kayit.ts degistir planKoru'nun sunucudaki karşılığı): plan yerine
// yazılır, kapsadığı bekleyen satırları düşer, veri sürümü artar; kalan bekleyen yoksa plan güncel sayılır. Bekleyen satırı yazılmaz, iz yazılır.
// tabanDataVer: ortak çalışmanın şimdiki veri sürümü; dizme başka bir sürümde hesaplandıysa plan güncel sayılmaz.
export function dizUygula(deger: unknown, k: DizKomutu, kisi: KomutKisisi, tabanDataVer: number): KomutSonucu {
  if (!nesne(deger)) return { hata: { tur: 'cakisma', ileti: 'Çalışma kaydı okunamadı; sayfayı yenileyin.' } };
  if (k.plan === null) return { deger, degisti: false };
  const eski = nesne(deger.plan) ? deger.plan : null;
  if (eski === null) return { hata: { tur: 'cakisma', ileti: 'Önce plan kurulmalı.' } };
  const hepsi = k.isler.includes('*');
  const kalan = bekleyenler(deger).filter((b) => !kapsar(k.isler, b));
  const onceki = typeof deger.dataVer === 'number' ? deger.dataVer : 0;
  const dataVer = onceki + 1;
  // Dizmeden sonra giren veri (imzaya girmeyen saha yazmaları) planda yoktur: plan güncel işaretlenmez, sayfa yeniden dizmeyi önerir.
  const eskiVeri = tabanDataVer !== k.onceki.dataVer;
  const yeni = kopya(deger);
  yeni.plan = { ...kopya(k.plan), dataVer: kalan.length === 0 && !eskiVeri ? dataVer : eski.dataVer, kim: kisi.kim, zaman: kisi.t, kaynak: 'uygula', oncekiOzet: eski.ozet ?? null,
    kapali: Array.isArray(deger.kapali) ? [...deger.kapali] : [] };
  yeni.bekleyen = kalan;
  yeni.dataVer = dataVer;
  if (nesne(yeni.locks)) kilitKaydiniAl(yeni.locks, k.kilit ?? kilitKaydi(k.plan.ops));
  const ayrinti = `${hepsi ? 'Bütün işler' : k.isler.join(', ')}${eskiVeri ? `; ${DIZ_ESKI_VERI}` : ''}`;
  yeni.iz = [{ t: kisi.t, kim: kisi.kim, rol: '', sayfa: kisi.sayfa, ne: 'Plan yeniden dizildi', ayrinti }, ...(Array.isArray(deger.iz) ? deger.iz : [])].slice(0, IZ_SINIRI);
  return { deger: yeni, degisti: true };
}

// Uygula'nın kararı (Risk K2): seçim eksikse çatışmalar; seçimden kalan komutlardan biri uygulanamıyorsa hiçbiri yazılmaz (bozuk);
// yoksa yazılacak değer. Değer girdinin kendisiyse yazılacak bir şey yoktur.
export type UygulaKarari =
  | { durum: 'secim'; catismalar: TaslakCatismasi[] }
  | { durum: 'bozuk'; ileti: string }
  | { durum: 'yaz'; deger: unknown; uygulanan: number; dusen: number; uyarilar: string[] };
// ara (3733): taban ile şimdiki imza (imza(c)) arasındaki değişikliklerin kaynakları (araDegisiklikleri). Verilmezse bütün fark
// başkasınınki sayılır.
export function uygulaKarari(c: unknown, taban: TaslakImzasi, l: readonly TaslakSatiri[], secim: Readonly<Record<string, 'benim' | 'onun'>>, kisi: KomutKisisi, h: TaslakHesaplari, ara?: readonly AraDegisiklik[], biten?: ReadonlySet<string>): UygulaKarari {
  const simdi = imza(c);
  const kalan = secimeGore(taban, simdi, l, secim, ara);
  if (kalan === null) return { durum: 'secim', catismalar: catismalar(taban, simdi, l, ara) };
  const o = oynat(c, kalan, kisi, h, biten);
  const bozuk = kalan.flatMap((s, i) => (o.hatalar[i] == null ? [] : [`${s.ne}: ${o.hatalar[i]!}`]));
  if (bozuk.length > 0) return { durum: 'bozuk', ileti: `Taslaktaki şu değişiklikler artık uygulanamıyor: ${bozuk.join('; ')}` };
  return { durum: 'yaz', deger: o.deger, uygulanan: kalan.length, dusen: l.length - kalan.length, uyarilar: o.uyarilar.filter((x) => x !== null) };
}

// Satırın tabanı kayda bir önceki satıra göre farkıyla yazılır; çoğunlukla boştur (ortak plan satırdan satıra değişmez).
export interface TabanFarki { yer?: Record<string, string | null>; ozet?: string; suren?: readonly string[] }
export type KayitliSatir = Omit<TaslakSatiri, 'taban'> & { taban?: TabanFarki };
export function tabanlariKapat(l: readonly TaslakSatiri[], ilkYer: Readonly<Record<string, string>>): KayitliSatir[] {
  let once: SatirTabani = { yer: ilkYer, ozet: '', suren: [] };
  return l.map(({ taban, ...s }) => {
    if (taban === undefined) return s;
    const o = once; once = taban;
    const yer = o.yer === taban.yer ? [] : [...new Set([...Object.keys(o.yer), ...Object.keys(taban.yer)])].filter((id) => o.yer[id] !== taban.yer[id]).map((id) => [id, taban.yer[id] ?? null] as const);
    return { ...s, taban: { ...(yer.length > 0 ? { yer: Object.fromEntries(yer) } : {}), ...(o.ozet === taban.ozet ? {} : { ozet: taban.ozet }), ...(esit(o.suren, taban.suren) ? {} : { suren: taban.suren }) } };
  });
}
export function tabanlariAc(l: readonly KayitliSatir[], ilkYer: Readonly<Record<string, string>>): TaslakSatiri[] {
  let once: SatirTabani = { yer: ilkYer, ozet: '', suren: [] };
  return l.map(({ taban: f, ...s }) => {
    if (f === undefined) return s;
    const yer = f.yer === undefined ? once.yer : Object.fromEntries(Object.entries({ ...once.yer, ...f.yer }).filter((x): x is [string, string] => x[1] !== null));
    once = { yer, ozet: f.ozet ?? once.ozet, suren: f.suren ?? once.suren };
    return { ...s, taban: once };
  });
}
