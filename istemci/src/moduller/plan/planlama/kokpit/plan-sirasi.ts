import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { emirYonu, planYonu, type EmirYonu } from '../ayarlar/alanlar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { EmirDurumu, KokpitEmri, KokpitIsi } from './kurallar.ts';
import type { SiraKarti } from './yerlestirme.ts';

// Plan sırası listesinin saf kuralları (4211, karar 1 A, 2 a). Liste sipariş kartlarıdır, çok emirli kartın emirleri altında durur. Sıra
// elle verilen sıradır (çalışmanın w.sira'sı): sıradaki kartlar başta, ötekiler plandaki başlangıçlarına göre, plansızlar sonda ve sırasız.
// Sıra değişince sözleşmenin 'sira' komutu yazılır: elle sıra listesi ve yeniden dizilecek emirler (sırası değişen ve aradaki emirler).

type Isler = Readonly<Record<string, Pick<KokpitIsi, 'S'>>>;

export const elleSira = (c: Pick<PlanlamaCalismasi, 'w'>): string[] => {
  const v = (c.w as Record<string, unknown>)['sira'];
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))] : [];
};

// Emrin plandaki ilk başlangıcı; planda yeri olan adımı yoksa null (plansız emir sıraya girmez).
export const emirBaslangici = (e: Pick<KokpitEmri, 'adimlar'>, isler: Isler): number | null => {
  const l = e.adimlar.flatMap((a) => (isler[a.id] === undefined ? [] : [isler[a.id]!.S]));
  return l.length > 0 ? Math.min(...l) : null;
};

export interface SiraliKart {
  k: SiraKarti;
  // Kartın emirleri sırasıyla: elle sıradakiler, sonra planlılar başlangıca göre, sonra plansızlar.
  emirler: KokpitEmri[];
  planli: boolean;
  elle: boolean;
}

const enKucuk = (l: readonly (number | undefined)[]): number | null => {
  const x = l.filter((v): v is number => v !== undefined);
  return x.length > 0 ? Math.min(...x) : null;
};
const SONSUZ = Number.POSITIVE_INFINITY;
// Partinin ana emri numarasından okunur ("<ana no>/<n>"); parti değilse null.
export const anaEmirNo = (no: string): string | null => (/\/\d+$/.test(no) ? no.replace(/\/\d+$/, '') : null);

// 4361: plan sırası sütunları. Kaynak Reçete ve Rota'nın emirleri ve malzemeleri, planlamanın sipariş bağı ve emir projeleri; okunamayan alan null.
export interface EmirBilgisi { tur: string | null; anaEmir: string | null; kod: string | null; ad: string | null; siparisAdedi: string | null; proje: { kod: string; ad: string } | null; takvim?: TakvimIsareti | null }
// 4371: iki satırlı teslim takvimi partilere dağıtılmadı; yalnız emrin kendi satırında (çok katmanlı düğümde değil).
export interface TakvimIsareti { ilkTermin: string; ilkAdet: number; satirSayisi: number }
interface BilgiKaynagi {
  emirler?: { orders?: readonly { id: string; no: string; tur: string; itemId: string; parentId: string | null }[] } | null;
  items?: readonly { id: string; code: string; name: string }[] | null;
  siparisBaglari?: Readonly<Record<string, { miktar?: string | null; takvim?: TakvimIsareti | null }>> | null;
  emirProjeleri?: Readonly<Record<string, { kod: string; ad: string }>> | null;
}
// Kullanıcı metni (4371): "Teslim takvimi dağıtılmadı; ilk teslim <gg.aa.yyyy>, <adet> adet".
export const takvimMetni = (t: TakvimIsareti): string => `Teslim takvimi dağıtılmadı; ilk teslim ${t.ilkTermin.split('-').reverse().join('.')}, ${t.ilkAdet.toLocaleString('tr-TR')} adet`;
export function emirBilgileri(d: BilgiKaynagi | null | undefined, emirler: readonly Pick<KokpitEmri, 'id' | 'no' | 'urun'>[]): Map<string, EmirBilgisi> {
  const sip = new Map((d?.emirler?.orders ?? []).map((o) => [o.id, o]));
  const mal = new Map((d?.items ?? []).map((x) => [x.id, x]));
  return new Map(emirler.map((e) => {
    // Çok katmanlı emrin düğümü ("<emir>-Y<n>") kökün sipariş ve projesini taşır; malzemesi düğümün ürünüdür (adı plandan).
    const kok = /^(.*?)(?:-Y\d+)+$/.exec(e.id)?.[1] ?? e.id, o = sip.get(kok), dugum = kok !== e.id;
    const m = o && !dugum ? mal.get(o.itemId) : undefined;
    const parentNo = o?.parentId ? sip.get(o.parentId)?.no ?? null : null;
    return [e.id, {
      tur: o?.tur ?? null, anaEmir: parentNo ?? anaEmirNo(e.no), kod: m?.code ?? null, ad: m?.name ?? (e.urun || null),
      siparisAdedi: d?.siparisBaglari?.[kok]?.miktar ?? null, proje: d?.emirProjeleri?.[kok] ?? null,
      takvim: dugum ? null : d?.siparisBaglari?.[kok]?.takvim ?? null,
    }];
  }));
}

export function siraliKartlar(kartlar: readonly SiraKarti[], isler: Isler, elle: readonly string[]): SiraliKart[] {
  const yer = new Map(elle.map((id, i) => [id, i]));
  const l = kartlar.map((k, i) => {
    const bas = new Map(k.emirler.map((e) => [e.id, emirBaslangici(e, isler)]));
    const emirler = k.emirler.map((e, j) => ({ e, j })).sort((a, b) => {
      const ya = yer.get(a.e.id) ?? SONSUZ, yb = yer.get(b.e.id) ?? SONSUZ;
      return ya - yb || (bas.get(a.e.id) ?? SONSUZ) - (bas.get(b.e.id) ?? SONSUZ) || a.j - b.j;
    }).map((x) => x.e);
    // 4361: aynı ana emrin partileri yan yana durur; öbeğin yeri ilk partisinin yeridir.
    const obek = new Map<string, KokpitEmri[]>();
    for (const e of emirler) { const a = anaEmirNo(e.no) ?? e.id, l = obek.get(a); if (l) l.push(e); else obek.set(a, [e]); }
    emirler.splice(0, emirler.length, ...[...obek.values()].flat());
    const rutbe = enKucuk(k.emirler.map((e) => yer.get(e.id)));
    const ilk = enKucuk(k.emirler.map((e) => bas.get(e.id) ?? undefined));
    return { s: { k, emirler, planli: ilk !== null, elle: rutbe !== null }, rutbe, ilk, i };
  });
  // Elle sıradakiler sıra yerine göre, ötekiler plandaki ilk başlangıca göre; eşitlikte kartların gelen sırası (termin) kalır.
  return l.sort((a, b) => (a.rutbe ?? SONSUZ) - (b.rutbe ?? SONSUZ) || (a.ilk ?? SONSUZ) - (b.ilk ?? SONSUZ) || a.i - b.i).map((x) => x.s);
}

// Listenin satırı. anahtar: kart satırında "k:<kart>", emir satırında "e:<emir>". Tek emirli kartın satırı hem kart hem emirdir.
export interface SiraSatiri {
  anahtar: string;
  kart: string;
  // Kart satırında kartın, emir satırında emrin kendisi.
  emirler: readonly KokpitEmri[];
  // Kartın altındaki emir satırı mı.
  alt: boolean;
  no: string;
  // 4361 b: satırın siparişi (no ve müşteri; siparişi okuyamayanda ikisi null); siparişsiz emirde null.
  siparis: { no: string | null; musteri: string | null } | null;
  // 4361: sütunlar (tür, ana emir, malzeme, sipariş adedi, proje) ve emrin adedi.
  bilgi: EmirBilgisi; adet: number | null;
  // Görünen sıra: "2" ya da "2.1"; planda yeri olmayan satırda null.
  sira: string | null;
  elle: boolean;
  termin: number | null; bitis: number | null;
  durum: EmirDurumu; gecikme: number | null;
}

const AGIR: Record<EmirDurumu, number> = { gec: 3, risk: 2, plansiz: 1, iyi: 0 };
const enAgir = (l: readonly KokpitEmri[]): EmirDurumu => l.reduce<EmirDurumu>((d, e) => (AGIR[e.durum] > AGIR[d] ? e.durum : d), 'iyi');
const enGec = (l: readonly (number | null)[]): number | null => { const x = l.filter((v): v is number => v !== null); return x.length > 0 ? Math.max(...x) : null; };
const enErken = (l: readonly (number | null)[]): number | null => { const x = l.filter((v): v is number => v !== null); return x.length > 0 ? Math.min(...x) : null; };
const BOS_BILGI: EmirBilgisi = { tur: null, anaEmir: null, kod: null, ad: null, siparisAdedi: null, proje: null };

// 4361 b: sipariş kırılımı yok; her satır bir emir ya da partidir, sipariş bir sütundur. Siparişsiz tek emir kartın kendi satırıdır (alt değil);
// siparişin ya da birden çok emri olan kartın emirleri kartın alt satırlarıdır (sıra "kart.emir"), art arda durur.
export function siraSatirlari(sk: readonly SiraliKart[], isler: Isler, bilgiler: ReadonlyMap<string, EmirBilgisi> = new Map()): SiraSatiri[] {
  const bilgi = (e: KokpitEmri): EmirBilgisi => bilgiler.get(e.id) ?? { ...BOS_BILGI, ad: e.urun || null, anaEmir: anaEmirNo(e.no) };
  let n = 0;
  return sk.flatMap((s): SiraSatiri[] => {
    const no = s.planli ? String(++n) : null;
    const tek = s.k.emirler.length === 1 && !s.k.siparis ? s.k.emirler[0]! : null;
    if (tek) {
      return [{
        anahtar: `k:${s.k.kok}`, kart: s.k.kok, emirler: s.emirler, alt: false, no: tek.no, siparis: null, bilgi: bilgi(tek), adet: tek.adet,
        sira: no, elle: s.elle, termin: s.k.termin, bitis: s.planli ? enGec(s.emirler.map((e) => e.bitis)) : null,
        durum: enAgir(s.emirler), gecikme: enGec(s.emirler.map((e) => e.gecikme)),
      }];
    }
    let j = 0;
    return s.emirler.map((e): SiraSatiri => {
      const planli = emirBaslangici(e, isler) !== null;
      return {
        anahtar: `e:${e.id}`, kart: s.k.kok, emirler: [e], alt: true, no: e.no, siparis: s.k.siparis, bilgi: bilgi(e), adet: e.adet,
        sira: no !== null && planli ? `${no}.${String(++j)}` : null, elle: s.elle, termin: e.termin, bitis: e.bitis, durum: e.durum, gecikme: e.gecikme,
      };
    });
  });
}
export const kartTermini = (l: readonly KokpitEmri[]): number | null => enErken(l.map((e) => e.termin));

// Sıra komutunun gövdesi (sözleşme taslakKomutu 'sira').
export interface SiraIstegi { sira: string[]; isler: string[] }
type Kart = Pick<SiraliKart, 'k' | 'emirler' | 'planli' | 'elle'>;
const planliEmirler = (s: Kart, isler: Isler): string[] => s.emirler.filter((e) => emirBaslangici(e, isler) !== null).map((e) => e.id);
// Elle sıradaki kartlar yeni sırasıyla düzleşir; her kartın emirleri kendi sırasıyla. Plansız emir sıraya yazılmaz.
const duzlestir = (kartlar: readonly Kart[], isler: Isler, emirSirasi?: { kart: string; emirler: readonly string[] }): string[] =>
  kartlar.flatMap((s) => (emirSirasi && s.k.kok === emirSirasi.kart ? [...emirSirasi.emirler] : planliEmirler(s, isler)));

// Kartı planlı kartlar arasında hedef yerine taşır (0 başta). Eski ile yeni yerin arkada olanına kadar bütün kartlar elle sıraya girer:
// üstünden geçilenler kurala bırakılsa yeniden dizilirken kendi aralarında yer değiştirirdi. Dizilecekler eski ile yeni yer arasındaki
// kartların emirleridir. Yer değişmiyorsa null.
export function kartTasi(sk: readonly Kart[], isler: Isler, kart: string, hedef: number): SiraIstegi | null {
  const P = sk.filter((s) => s.planli), i = P.findIndex((s) => s.k.kok === kart);
  if (i < 0) return null;
  const j = Math.max(0, Math.min(P.length - 1, hedef));
  if (i === j && P[i]!.elle) return null;
  const yeni = [...P]; const [x] = yeni.splice(i, 1); yeni.splice(j, 0, x!);
  const elle = new Set([...P.filter((s) => s.elle).map((s) => s.k.kok), ...yeni.slice(0, Math.max(i, j) + 1).map((s) => s.k.kok)]);
  const araliktaki = P.slice(Math.min(i, j), Math.max(i, j) + 1);
  return { sira: duzlestir(yeni.filter((s) => elle.has(s.k.kok)), isler), isler: araliktaki.flatMap((s) => planliEmirler(s, isler)) };
}

// Çok emirli kartta emri kendi kartı içinde taşır. Kart elle değilse bulunduğu yere kadar olan kartlarla elle sıraya girer.
export function emirTasi(sk: readonly Kart[], isler: Isler, emir: string, hedef: number): SiraIstegi | null {
  const P = sk.filter((s) => s.planli), i = P.findIndex((s) => s.emirler.some((e) => e.id === emir));
  if (i < 0) return null;
  const E = planliEmirler(P[i]!, isler), a = E.indexOf(emir);
  if (a < 0) return null;
  const b = Math.max(0, Math.min(E.length - 1, hedef));
  if (a === b) return null;
  const yeniE = [...E]; yeniE.splice(a, 1); yeniE.splice(b, 0, emir);
  const elle = new Set([...P.filter((s) => s.elle).map((s) => s.k.kok), ...P.slice(0, i + 1).map((s) => s.k.kok)]);
  return { sira: duzlestir(P.filter((s) => elle.has(s.k.kok)), isler, { kart: P[i]!.k.kok, emirler: yeniE }), isler: E.slice(Math.min(a, b), Math.max(a, b) + 1) };
}

// Seçili kartları başa alır (seçilenlerin ve üstünden geçilenlerin kendi aralarındaki sıra korunur). Dizilecekler baştan en arkadaki seçili
// karta kadar olanlardır.
export function basaAl(sk: readonly Kart[], isler: Isler, kartlar: ReadonlySet<string>): SiraIstegi | null {
  const P = sk.filter((s) => s.planli), secili = P.filter((s) => kartlar.has(s.k.kok));
  if (secili.length === 0) return null;
  const yeni = [...secili, ...P.filter((s) => !kartlar.has(s.k.kok))];
  if (yeni.every((s, i) => s === P[i]) && secili.every((s) => s.elle)) return null;
  const son = Math.max(...secili.map((s) => P.indexOf(s)));
  const elle = new Set([...P.filter((s) => s.elle).map((s) => s.k.kok), ...P.slice(0, son + 1).map((s) => s.k.kok)]);
  return { sira: duzlestir(yeni.filter((s) => elle.has(s.k.kok)), isler), isler: P.slice(0, son + 1).flatMap((s) => planliEmirler(s, isler)) };
}

// Elle sırayı kaldırır: sıradaki emirler yeniden kuralla dizilir. Elle sıra yoksa null.
export function elleSirayiKaldir(sk: readonly Kart[], isler: Isler): SiraIstegi | null {
  const l = sk.filter((s) => s.planli && s.elle).flatMap((s) => planliEmirler(s, isler));
  return l.length === 0 ? null : { sira: [], isler: l };
}

export const siraKomutu = (x: SiraIstegi): TaslakKomutu => ({ tur: 'sira', sira: x.sira, isler: x.isler });

// Sıranın kişiye okunan özeti (bırakmadan önce ve etkinin başlığında).
export function siraIpucu(sk: readonly Kart[], kart: string, hedef: number): string {
  const P = sk.filter((s) => s.planli), i = P.findIndex((s) => s.k.kok === kart);
  if (i < 0) return '';
  const j = Math.max(0, Math.min(P.length - 1, hedef)), ad = P[i]!.k.siparis?.no ?? P[i]!.emirler[0]?.no ?? kart;
  const arada = Math.abs(i - j);
  return i === j ? `${ad} yeri aynı, ${String(j + 1)}. sırada sabit kalır.` : `${ad} ${String(j + 1)}. sıraya geçer; ${arada === 1 ? 'aradaki 1 sipariş' : `aradaki ${String(arada)} sipariş`} yeniden dizilir. Başlamış ve kilitli iş yerinde kalır.`;
}

// İmlecin yanındaki kısa yazı. Siparişin bir emri tutulsa da bütün sipariş taşınır; kaç emrin birlikte gittiği yazar.
export function birakYazisi(sk: readonly Kart[], kart: string, hedef: number): string {
  const P = sk.filter((s) => s.planli), i = P.findIndex((s) => s.k.kok === kart);
  if (i < 0) return '';
  const j = Math.max(0, Math.min(P.length - 1, hedef)), n = P[i]!.emirler.length;
  if (i === j) return P[i]!.elle ? 'Yeri değişmez' : `Yeri aynı, ${String(j + 1)}. sırada sabit kalır`;
  return `${String(j + 1)}. sıraya geçer${n > 1 ? `, siparişin ${String(n)} emri birlikte` : ''}`;
}

// Satırın yönü: emirlerinin yönü aynıysa o, değilse karışık.
export function satirYonu(c: PlanlamaCalismasi, emirler: readonly Pick<KokpitEmri, 'id'>[]): EmirYonu | 'karisik' {
  const l = [...new Set(emirler.map((e) => emirYonu(c, e.id)))];
  return l.length === 1 ? l[0]! : l.length === 0 ? 'plan' : 'karisik';
}
export const YON_YAZISI: Record<EmirYonu | 'karisik', string> = { plan: 'Plan gibi', ileri: 'İleri', geri: 'Geri', karisik: 'Karışık' };
export const planYonuYazisi = (c: PlanlamaCalismasi): string => (planYonu(c) === 'geri' ? 'Geri' : 'İleri');

// Satıra (ya da seçime) verilen yön emir başına yön komutudur; yönü zaten o olan emir yazılmaz. Geri yalnız terminli emre verilir.
export function yonKomutlari(c: PlanlamaCalismasi, emirler: readonly Pick<KokpitEmri, 'id' | 'termin'>[], yon: EmirYonu): { komutlar: TaslakKomutu[]; terminsiz: number } {
  const uygun = emirler.filter((e) => yon !== 'geri' || e.termin !== null);
  return {
    komutlar: uygun.filter((e) => emirYonu(c, e.id) !== yon).map((e): TaslakKomutu => ({ tur: 'yon', emirId: e.id, yon })),
    terminsiz: emirler.length - uygun.length,
  };
}

// Seçim: kart satırı kartın bütün emirlerini, emir satırı yalnız kendini seçer.
export function secimEmirleri(satirlar: readonly SiraSatiri[], secim: ReadonlySet<string>): KokpitEmri[] {
  const l = new Map<string, KokpitEmri>();
  for (const s of satirlar) if (secim.has(s.anahtar)) for (const e of s.emirler) l.set(e.id, e);
  return [...l.values()];
}
// Seçimin kartları: kart satırı seçiliyse ya da bir emri seçiliyse kart sayılır.
export const secimKartlari = (satirlar: readonly SiraSatiri[], secim: ReadonlySet<string>): Set<string> =>
  new Set(satirlar.filter((s) => secim.has(s.anahtar)).map((s) => s.kart));
// "2 emir seçili" (4361 b: sipariş satırı yok, her satır bir emirdir).
export function secimOzeti(satirlar: readonly SiraSatiri[], secim: ReadonlySet<string>): string {
  return `${String(satirlar.filter((s) => secim.has(s.anahtar)).length)} emir seçili`;
}

// 4361 (Arayüz bicim): uzun emir ve ana emir no ortadan kısalır; ayırt eden son kısım (-005, /2) görünür kalır, tamamı ipucundadır.
export const KISA_NO = 22;
export function ortadanKisalt(no: string, en = KISA_NO): string {
  if (no.length <= en) return no;
  const son = Math.ceil((en - 1) / 2);
  return `${no.slice(0, en - 1 - son)}…${no.slice(-son)}`;
}
// Sıra sütununun sıra değeri: "2.10" sayı gibi (2, 10) sıralanır; plansız sonda.
export const siraDegeri = (s: SiraSatiri): number | null => {
  if (s.sira === null) return null;
  const [a, b] = s.sira.split('.');
  return Number(a) * 10_000 + (b === undefined ? 0 : Number(b));
};
