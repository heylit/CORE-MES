import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { cikarmaOku } from '#paylasilan/plan-cikarilan.ts';
import { donemSecici, gununDuzeni, kisiVardiyasi } from '#paylasilan/vardiya-donemi.ts';
import type { EmirNo } from '../ortak/emir-no.ts';
import { acikSaat, saatOku, zamanTanisiYazisi, type Bitenler, type BolmeNedenleri, type Derleme, type OkunanPlan, type PlanPayi } from '../motor/kurallar.ts';
import { gununVardiyalari, vardiyaTanimi } from '../tezgah-takvimi.ts';
import { adimAdi, type Personel, type PlanlamaCalismasi } from '../tipler.ts';
import type { BagTuru } from '../../../../ortak/gantt/ok-yolu.ts';
import type { GanttOlcegi } from '../../../../ortak/gantt/olcek.ts';

// Kokpit'in saf kuralları (kart 3151): tahtanın, matrisin ve sorun turunun okuduğu model çalışmadan ve kayıtlı plandan kurulur.
// Saat ekseni çalışmanın eksenidir (başlangıç gününün 00:00'ından saat). Veri yoksa null; sıfır uydurulmaz.

export type EmirDurumu = 'gec' | 'risk' | 'plansiz' | 'iyi';
// Termine bu kadar saatten az kalan, geç kalmayan emir risklidir (ön izlemedeki "termine 8 saatten az").
export const RISK_SAATI = 8;

export interface KokpitIsi {
  id: string; job: string; ad: string; m: string; S: number; C: number;
  // Biten iş ve fason adım tahtadan taşınmaz. Süren iş taşınınca durdurulmuş sayılır: yapılan kısım yerinde kalır, kalan adet taşınır (3414-6 a).
  basladi: boolean; fason: boolean; kilitli: boolean; bitti?: boolean;
  // Durdurulup kalanı taşınan, sahada hâlâ süren iş (3414-7 a): operatör terminalde durdurana kadar canlıda eski yerinde kalır.
  durdurmaBekliyor?: boolean;
  // Rotadaki yeri (0'dan).
  sira: number;
  // 3457: ufkun sonuna kadar yerleşti; bu kadar saati ufkun dışında.
  ufukDisi?: number;
  // 3681: bölünmüş adımın payı. Birinci payın kimliği adımın kimliğidir; diğer paylar `<adım>~<no>` kimliğiyle `adim` alanında adımı taşır.
  pay?: PlanPayi; adim?: string;
  // Bölünmemiş, başlamış adımda sayılmış adet.
  sayilan?: number;
  // 4236 K1: süren adımın adedi ve standart parça süresi (açık saat); olması gereken adet bundan.
  std?: StandartSure;
}
// 4236 K1: A adımın adedi; birim bir parçanın standart süresi (saat): sunucunun kalan süresi / kalan adet, motorun süren işin bitişini
// kurduğu aynı süre (verim dahil; parça sayılmadıysa ayar da içindedir). Kalan adet yoksa null. n: sunucunun sağlam sayımı.
export interface StandartSure { A: number; birim: number | null; n?: number }
export function standartSureler(c: { gercek?: unknown }): Map<string, StandartSure> {
  const y = new Map<string, StandartSure>();
  const g = c.gercek;
  if (typeof g !== 'object' || g === null) return y;
  for (const [id, v] of Object.entries(g as Record<string, unknown>)) {
    if (typeof v !== 'object' || v === null) continue;
    const { A, n, kalan } = v as Record<string, unknown>;
    if (typeof A !== 'number' || !(A > 0)) continue;
    const kalanAdet = typeof n === 'number' ? A - n : A;
    y.set(id, { A, birim: kalanAdet > 0 && typeof kalan === 'number' && kalan > 0 ? kalan / kalanAdet : null, ...(typeof n === 'number' ? { n } : {}) });
  }
  return y;
}
// Payın bağlı olduğu adımın kimliği; bölünmemiş işte işin kendisi.
export const adimKimligi = (x: Pick<KokpitIsi, 'id' | 'adim'>): string => x.adim ?? x.id;
// Adımın bütün payları (birinci pay önde); bölünmemiş adımda tek iş, planda yeri yoksa boş.
export function adimPaylari(m: Pick<KokpitModeli, 'isler'>, adim: string): KokpitIsi[] {
  const x = m.isler[adim];
  if (!x) return [];
  const n = x.pay?.n ?? 1;
  return [x, ...Array.from({ length: n - 1 }, (_, k) => m.isler[`${adim}~${String(k + 2)}`]).filter((y): y is KokpitIsi => y !== undefined)];
}
// Adımın bitişi: son payın bitişi (ardıl bütün payları bekler).
export const adimSonu = (m: Pick<KokpitModeli, 'isler'>, adim: string): number | null => { const l = adimPaylari(m, adim); return l.length ? Math.max(...l.map((y) => y.C)) : null; };
// onculler: adımın rotadaki bitmemiş öncülleri ve bağ türü (b: öncül bitince başlar, o: örtüşmeli, öncül bitmeden başlayabilir).
// 4367: AQL lot kuralı olan kalite adımının numunesi (Kalite Merkezi, motor girdisi D.opNumune): plan süresi numune başınadır. N adımın
// adedi, n numune; siddet Normal, Sıkılaştırılmış ya da Durduruldu (n = N). Kuralsız adımda yok.
// musteri: kural opun değil emrin müşterisinin (Kalite Merkezi müşteri AQL listesi, 4367 D5).
export interface KokpitAqlsi { n: number; N: number; siddet: string | null; seviye: string | null; mj: string | null; musteri?: true }
export interface KokpitAdimi { id: string; ad: string; adaylar: string[]; onculler?: readonly (readonly [string, BagTuru])[]; aql?: KokpitAqlsi }
const metinMi = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
export function adimAqlsi(D: { readonly [alan: string]: unknown }, id: string): KokpitAqlsi | null {
  const l = D['opNumune'], x = l !== null && typeof l === 'object' ? (l as Record<string, unknown>)[id] : undefined;
  if (x === null || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (typeof r['n'] !== 'number' || typeof r['N'] !== 'number' || !(r['N'] > 0) || !Number.isFinite(r['n'])) return null;
  return { n: r['n'], N: r['N'], siddet: metinMi(r['siddet']), seviye: metinMi(r['seviye']), mj: metinMi(r['mj']), ...(r['kaynak'] === 'musteri' ? { musteri: true as const } : {}) };
}
export const AQL_NORMAL = 'Normal';
// Kartta ve şeritte kısa yazı; sıkılaştırılmış ve durdurulmuşta sıkılık eklenir.
export function aqlYazisi(a: KokpitAqlsi): { kisa: string; kart: string; normal: boolean } {
  const normal = a.siddet === null || a.siddet === AQL_NORMAL;
  const durdu = a.siddet === 'Durduruldu';
  return {
    normal,
    kisa: `AQL ${String(a.n)} numune${normal ? '' : durdu ? ' (%100, durduruldu)' : ' (sıkı)'}`,
    kart: `AQL ${String(a.n)}/${String(a.N)} numune${normal ? '' : ` · ${durdu ? '%100 muayene, durduruldu' : 'sıkılaştırılmış'}`}`,
  };
}
// Sınır dakika çözünürlüğünde yarı açıktır (plan dakikayla yazılır, 3662): aynı dakikada biten ve başlayan adım ters sayılmaz.
// Tahtada çizilen bağ: öncülün ve ardılın planda yeri vardır. ters: "bitince" bağlı ardıl öncülü bitmeden başlıyor (geçersiz sıra).
// Bölünmüş adımda bağ paylar arasındadır: ardılın her payı öncülün bütün paylarını bekler (motor), ok her öncül payından her ardıl payına çizilir.
export interface AdimBagi { kimden: string; kime: string; tur: BagTuru; ters: boolean }
export function adimBaglari(emirler: readonly KokpitEmri[], isler: Readonly<Record<string, KokpitIsi>>): AdimBagi[] {
  return emirler.flatMap((e) => e.adimlar.flatMap((a) => (a.onculler ?? []).flatMap(([kimden, tur]): AdimBagi[] => {
    const oC = adimSonu({ isler }, kimden);
    if (oC === null) return [];
    const ardillar = adimPaylari({ isler }, a.id);
    return adimPaylari({ isler }, kimden).flatMap((o) => ardillar.map((x) => ({ kimden: o.id, kime: x.id, tur, ters: tur === 'b' && Math.round(x.S * 60) < Math.round(oC * 60) })));
  })));
}
// Bağın bir ucu verilen adımın (ya da payının) payı mı.
export const bagAdimda = (b: AdimBagi, isler: Readonly<Record<string, KokpitIsi>>, adim: string): boolean =>
  [b.kimden, b.kime].some((id) => { const x = isler[id]; return x !== undefined && adimKimligi(x) === adim; });
// Adımın bağımlılık yazısı (3330): öncül, emrin operasyon listesindeki sıra numarasıyla (tablodaki # sütunu). uzun tablo sütunudur
// ("1 Torna · bitince"), kisa dar ekranda ve listede adın yanındadır ("1 Torna bitince", "2 Freze ile örtüşmeli"). Bekleyen öncülü yoksa null.
export function bagimlilik(e: Pick<KokpitEmri, 'adimlar'>, a: KokpitAdimi): { uzun: string; kisa: string } | null {
  const l = (a.onculler ?? []).flatMap(([q, tur]) => { const i = e.adimlar.findIndex((x) => x.id === q); return i < 0 ? [] : [{ no: String(i + 1), ad: e.adimlar[i]!.ad, tur }]; });
  if (l.length === 0) return null;
  return {
    uzun: l.map((x) => `${x.no} ${x.ad} · ${x.tur === 'o' ? 'örtüşmeli (bitmeden başlayabilir)' : 'bitince'}`).join('; '),
    kisa: l.map((x) => `${x.no} ${x.ad} ${x.tur === 'o' ? 'ile örtüşmeli' : 'bitince'}`).join(' · '),
  };
}
export { okYolu, okUcu } from '../../../../ortak/gantt/ok-yolu.ts';
export type { BagTuru, OkKutusu, OkEngeli } from '../../../../ortak/gantt/ok-yolu.ts';
export type Cikarilma = 'tam' | 'kalan';
export interface KokpitEmri {
  id: string; no: string; urun: string; adet: number;
  termin: number | null; bitis: number | null;
  durum: EmirDurumu;
  // Artı: terminden sonra biter (saat). Plansızda ve terminsizde null.
  gecikme: number | null;
  // 3457: adımlarının ufkun dışında kalan saati; ufka sığan emirde yok. Böyle emir geç sayılır.
  ufukEksik?: number;
  // 5388: emri planlamacı plandan çıkardı. kalan: bir bölümü başlamış, yalnız başlamamış adımları çıktı. Durumu plansızdır.
  cikarildi?: Cikarilma;
  adimlar: KokpitAdimi[];
}
// grup: planın istasyon kimliği; grupAdi istasyonun adı (yoksa kodu), 3B istasyona göre toplarken başlık olur.
export interface KokpitTezgahi { id: string; kod: string; ad: string; fason: boolean; grup?: string; grupAdi?: string }
// ariza: olaydan gelen (şu anki) arıza; değilse çalışmanın duruş listesinden planlı duruş, neden'i ile.
// neden 'duruş': Vardiya ekranında girilen planlı duruş (baslik onun başlığı). neden 'ek': emre sonradan eklenen adım (rework, tamir, ek);
// baslik adımı, emri ve operasyonu yazar.
export interface KokpitDurusu { a: number; b: number; ariza: boolean; neden?: 'arıza' | 'bakım' | 'duruş' | 'ek'; baslik?: string }
export interface KokpitModeli {
  simdi: number;
  // Vardiya'nın planlı duruşlarının okunduğu pencerenin sonu (duruşu okunmayan ilk günün başı, plan saati); bilinmiyorsa null ya da yok.
  durusSonu?: number | null;
  tezgahlar: KokpitTezgahi[];
  isler: Record<string, KokpitIsi>;
  emirler: KokpitEmri[];
  // 3681 (D): motorun uygulayamadığı elle bölmenin nedeni (adım kimliği → yazı).
  bolme?: BolmeNedenleri;
  // Tahtanın ekseni: bugünden önce başlamış en erken işin günü (en çok GECMIS_GUNU geriye; yoksa bugün) ve son işin bittiği günün sonu
  // (bugünden en az iki hafta). Tahta açılışta yine şimdiye kayar.
  bas: number; son: number;
  // Bugünün 00:00'ı: Matris, 3B ve yük yüzdeleri buradan sayar. Verilmezse bas.
  bugun?: number;
  // Tezgâhın açık saat pencereleri (hamle adayı açık saate oturur); bilinmeyen tezgâh hep açık sayılır.
  acik: Record<string, readonly (readonly [number, number])[]>;
  // Tezgâhın duruşları (saat aralığı). ariza: makine arızası olayından gelen; değilse planlı duruş (bakım).
  durus: Record<string, readonly KokpitDurusu[]>;
  // Tezgâhın bugünden sonraki ek mesaileri (3282 2a-2); satır başlığında "+ ek mesai" yazılır.
  mesai?: Record<string, readonly (KokpitEkMesaisi & { vardiyaAd: string })[]>;
}

// Eksen geriye en çok bu kadar gün uzar (ileriye en az iki hafta ile aynı ölçü): eski süren işin başı görünür, tahta uzayıp ağırlaşmaz.
export const GECMIS_GUNU = 14;
export const bugunBasi = (m: Pick<KokpitModeli, 'bas' | 'bugun'>): number => m.bugun ?? m.bas;
const FASON_SATIRI = '@';
export const fasonMu = (m: string): boolean => m.startsWith('@');
// Fason adım (dış kontrol ve firması belirsiz fason dahil) motordan her zaman bir '@' adayla gelir. Adayı olmayan adım fason değildir:
// atölyede yapılır ama uygun makinesi ya da kişisi yoktur. Kokpit'in bütün görünümleri ayrımı buradan okur.
export const fasonAdimiMi = (a: Pick<KokpitAdimi, 'adaylar'>): boolean => a.adaylar.length > 0 && a.adaylar.every(fasonMu);
export const kaynaksizMi = (a: Pick<KokpitAdimi, 'adaylar'>): boolean => a.adaylar.length === 0;
export const KAYNAKSIZ = 'Uygun kaynak yok';

const PLANLI_DURUS = 'planlı duruş';
function durusNedeni(x: Record<string, unknown>): Pick<KokpitDurusu, 'neden' | 'baslik'> {
  if (x['neden'] !== PLANLI_DURUS) return { neden: x['neden'] === 'bakım' ? 'bakım' : 'arıza' };
  return { neden: 'duruş', ...(typeof x['baslik'] === 'string' && x['baslik'] !== '' ? { baslik: x['baslik'] } : {}) };
}
export const durusAdi = (neden: string | null | undefined, baslik?: string | null): string =>
  (neden === 'ek' ? baslik ?? 'Ek operasyon' : neden === PLANLI_DURUS || neden === 'duruş' ? `Planlı duruş${baslik ? ` (${baslik})` : ''}` : neden === 'bakım' ? 'Bakım' : 'Arıza');
export function modelKur(c: PlanlamaCalismasi, p: OkunanPlan | null, cx: Derleme, emirNo: EmirNo): KokpitModeli {
  const simdi = cx.now;
  const urunAdi = new Map(c.D.urunler.map((u) => [u.id, u.ad ?? u.id]));
  const siparis = new Map(c.D.siparisler.map((s) => [s.id, s]));
  const isler: Record<string, KokpitIsi> = {};
  const bekleyen = durdurmaBekleyenler(c);
  const std = standartSureler(c as { gercek?: unknown });
  // Çıkarılan adımın eski yeri, plan yeniden dizilene kadar kayıtta durur; ekranda yeri yoktur.
  const cikarma = cikarmaOku(c);
  const emirler: KokpitEmri[] = [];
  const digerPaylar = new Map<string, [string, NonNullable<OkunanPlan>['ops'][string]][]>();
  for (const [id, x] of Object.entries(p?.ops ?? {})) if (x.pay && x.pay.no > 1 && id.includes('~')) { const k = id.split('~')[0]!; digerPaylar.set(k, [...(digerPaylar.get(k) ?? []), [id, x]]); }
  let enSon = simdi;
  for (const j of Object.values(cx.jobs)) {
    const s = siparis.get(j.id);
    let yerlesen = 0, bitis: number | null = null, ufukEksik = 0;
    j.ops.forEach((a, sira) => {
      const x = p?.ops[a.id];
      if (!x || !Number.isFinite(x.S) || !Number.isFinite(x.C) || cikarma.cikan(a.id)) return;
      yerlesen++;
      isler[a.id] = { id: a.id, job: j.id, ad: a.ad, m: x.m, S: x.S, C: x.C, basladi: x.act, fason: x.fas || fasonMu(x.m), kilitli: !!c.locks[a.id], sira, ...(x.bitti ? { bitti: true } : {}), ...(bekleyen.has(a.id) ? { durdurmaBekliyor: true } : {}), ...(x.ufukDisi ? { ufukDisi: x.ufukDisi } : {}), ...(x.pay ? { pay: x.pay } : {}), ...(x.sayilan !== undefined ? { sayilan: x.sayilan } : {}), ...(x.act && !x.bitti && std.get(a.id) ? { std: std.get(a.id)! } : {}) };
      ufukEksik += x.ufukDisi ?? 0;
      bitis = bitis === null ? x.C : Math.max(bitis, x.C);
      enSon = Math.max(enSon, x.C);
      for (const [pid, y] of digerPaylar.get(a.id) ?? []) {
        if (!Number.isFinite(y.S) || !Number.isFinite(y.C)) continue;
        isler[pid] = { id: pid, adim: a.id, job: j.id, ad: a.ad, m: y.m, S: y.S, C: y.C, basladi: y.act, fason: y.fas || fasonMu(y.m), kilitli: !!c.locks[a.id], sira, ...(y.bitti ? { bitti: true } : {}), ...(y.ufukDisi ? { ufukDisi: y.ufukDisi } : {}), pay: y.pay!, ...(y.act && !y.bitti && std.get(a.id) ? { std: { A: y.pay!.adet, birim: std.get(a.id)!.birim } } : {}) };
        ufukEksik += y.ufukDisi ?? 0;
        bitis = Math.max(bitis, y.C);
        enSon = Math.max(enSon, y.C);
      }
    });
    const plansiz = j.ops.length > 0 && yerlesen < j.ops.length;
    const gecikme = plansiz || bitis === null || j.due === null ? null : bitis - j.due;
    const durum: EmirDurumu = plansiz ? 'plansiz' : gecikme === null ? 'iyi' : gecikme > 0.01 ? 'gec' : gecikme > -RISK_SAATI ? 'risk' : 'iyi';
    if (!j.ops.length) continue;
    emirler.push({
      id: j.id, no: emirNo(j.id), urun: urunAdi.get(s?.urun ?? '') ?? s?.ad ?? '', adet: j.adet, termin: j.due, bitis: plansiz ? null : bitis, durum, gecikme, ...(ufukEksik > 0 ? { ufukEksik } : {}), ...(plansiz && cikarma.disarida(j.id) ? { cikarildi: yerlesen > 0 ? 'kalan' as const : 'tam' as const } : {}),
      adimlar: j.ops.map((a) => { const aql = adimAqlsi(c.D, a.id); return { id: a.id, ad: a.ad, adaylar: a.c, ...(a.pr.length ? { onculler: a.pr.map(([q, t]) => [q, t === 'o' ? 'o' : 'b'] as const) } : {}), ...(aql ? { aql } : {}) }; }),
    });
  }
  const tezgahlar: KokpitTezgahi[] = c.D.tezgahlar.filter((t) => cx.M[t.id]).map((t) => ({ id: t.id, kod: t.kod ?? t.ad ?? t.id, ad: t.kod ? t.ad ?? '' : '', fason: false, ...(t.grup ? { grup: t.grup } : {}), ...(t.grupAd ?? t.grupKod ? { grupAdi: t.grupAd ?? t.grupKod } : {}) }));
  if (Object.values(isler).some((x) => x.fason)) tezgahlar.push({ id: FASON_SATIRI, kod: 'Fason', ad: 'dış atölye', fason: true });
  const bugun = Math.floor(simdi / 24) * 24;
  const enErken = Object.values(isler).reduce((t, x) => Math.min(t, x.S), bugun);
  const bas = Math.max(bugun - GECMIS_GUNU * 24, Math.floor(enErken / 24) * 24);
  const acik = Object.fromEntries(Object.values(cx.M).map((t) => [t.id, t.sw]));
  const durus: Record<string, KokpitDurusu[]> = {};
  for (const d of cx.g.down) {
    if (d.to <= bas) continue;
    const ayni = (x: Record<string, unknown>): boolean => String(x['m']) === d.m && x['from'] === d.from && x['to'] === d.to;
    const ekAdim = c.ekAdimlar?.find(ayni);
    if (ekAdim) { (durus[d.m] ??= []).push({ a: d.from, b: d.to, ariza: false, neden: 'ek', ...(typeof ekAdim['baslik'] === 'string' ? { baslik: ekAdim['baslik'] } : {}) }); continue; }
    const plan = c.down.find(ayni);
    (durus[d.m] ??= []).push(plan ? { a: d.from, b: d.to, ariza: false, ...durusNedeni(plan) } : { a: d.from, b: d.to, ariza: true });
  }
  const mesai: Record<string, (KokpitEkMesaisi & { vardiyaAd: string })[]> = {};
  for (const e of kokpitEkMesaileri(c)) if (e.gun * 24 >= bugun) (mesai[e.m] ??= []).push({ ...e, vardiyaAd: vardiyaAdi(c, e.vardiya, e.gun) });
  for (const l of Object.values(mesai)) l.sort((x, y) => x.gun - y.gun);
  return { simdi, durusSonu: typeof c.durusOkumaSonu === 'string' ? saatOku(c.D, c.durusOkumaSonu) : null, tezgahlar, isler, emirler, ...(p?.bolme && Object.keys(p.bolme).length ? { bolme: p.bolme } : {}), bas, bugun, son: Math.max(bugun + 14 * 24, Math.ceil(enSon / 24) * 24 + 24), acik, durus, mesai };
}
export const gunYazisi = (g: number, zaman: (t: number) => string): string => zaman(g * 24).replace(/ \d\d:\d\d$/, '');
export const ekMesaiYazisi = (l: readonly (KokpitEkMesaisi & { vardiyaAd: string })[], zaman: (t: number) => string): string =>
  `Ek mesai: ${l.map((e) => `${gunYazisi(e.gun, zaman)} ${e.vardiyaAd}`).join(', ')}`;

// Tezgâh şu anda arızadaysa o arıza (başlığa "arızada · bitiş" yazılır). Planlı duruş kapalı saat gibi taralıdır, başlığa yazılmaz.
export const suAndakiDurus = (m: Pick<KokpitModeli, 'durus' | 'simdi'>, tezgah: string): KokpitDurusu | null =>
  m.durus[tezgah]?.find((d) => d.ariza && d.a <= m.simdi && m.simdi < d.b) ?? null;
export const durusYazisi = (d: KokpitDurusu, zaman: (t: number) => string): string => `arızada · ${zaman(d.b).slice(6)}`;
export const planliDurusYazisi = (d: KokpitDurusu, zaman: (t: number) => string): string =>
  `${durusAdi(d.neden, d.baslik)} · ${zaman(d.a)} → ${zaman(d.b)}`;

// Fason işler tek satırda toplanır (fasoncu kimliği satır değildir).
export const satirKimligi = (x: Pick<KokpitIsi, 'm' | 'fason'>): string => (x.fason ? FASON_SATIRI : x.m);

export interface Sayim { gec: number; risk: number; plansiz: number }
export function sayim(emirler: readonly KokpitEmri[]): Sayim {
  const n: Sayim = { gec: 0, risk: 0, plansiz: 0 };
  for (const e of emirler) if (e.durum !== 'iyi') n[e.durum]++;
  return n;
}

// Üstteki iki iş süzgeci. Üretimde: sahada başlamış, bitmemiş işi olan emir. Bugün: bugün yapılacak işi olan emir (süren iş ve gün bitmeden
// başlayacak iş; fasondaki iş atölyenin bugünü değildir).
export type IsSuzgeci = 'bugun' | 'uretimde';
export function isSuzgecleri(m: Pick<KokpitModeli, 'isler' | 'simdi'>): Record<IsSuzgeci, ReadonlySet<string>> {
  const bugun = new Set<string>(), uretimde = new Set<string>(), gunSonu = (Math.floor(m.simdi / 24) + 1) * 24;
  for (const x of Object.values(m.isler)) {
    if (x.bitti === true || x.fason) continue;
    if (x.basladi) uretimde.add(x.job);
    if (x.basladi || x.S < gunSonu) bugun.add(x.job);
  }
  return { bugun, uretimde };
}

const AGIRLIK: Record<EmirDurumu, number> = { gec: 0, risk: 1, plansiz: 2, iyi: 3 };
// Sorunlu emirler: en ağırı önce (geç, riskli, plansız), aynı durumda en çok geciken, sonra termini yakın olan. Planlamacının plandan
// çıkardığı emir sorun değildir.
export function sorunlular(emirler: readonly KokpitEmri[]): KokpitEmri[] {
  return emirler.filter((e) => e.durum !== 'iyi' && e.cikarildi === undefined).sort((a, b) =>
    AGIRLIK[a.durum] - AGIRLIK[b.durum] || (b.gecikme ?? 0) - (a.gecikme ?? 0) || (a.termin ?? Infinity) - (b.termin ?? Infinity));
}
// Matris sırası: sorunlular üstte, sonra termin.
export function matrisSirasi(emirler: readonly KokpitEmri[]): KokpitEmri[] {
  return [...emirler].sort((a, b) => AGIRLIK[a.durum] - AGIRLIK[b.durum] || (a.termin ?? Infinity) - (b.termin ?? Infinity));
}

// Arama: emir no, ürün ve işlerinin tezgâh kodu.
export function aramaUyar(e: KokpitEmri, m: KokpitModeli, ara: string): boolean {
  const q = ara.trim().toLocaleLowerCase('tr-TR');
  if (!q) return true;
  const kod = new Map(m.tezgahlar.map((t) => [t.id, t.kod]));
  const metin = [e.no, e.urun, ...e.adimlar.map((a) => { const x = m.isler[a.id]; return x ? kod.get(satirKimligi(x)) ?? '' : ''; })].join(' ').toLocaleLowerCase('tr-TR');
  return metin.includes(q);
}

// Ölçek ve bağ oku APQP ile ortaktır (ortak/gantt).
export { OLCEKLER, SAAT_ENI, uzakMi, YAKIN_EN_AZ, YAKIN_EN_COK, yakinSinirla, yakinOlcegi, surguDegeri, surgudenEn, sigdirma, olcekKomsusu } from '../../../../ortak/gantt/olcek.ts';
export type { GanttOlcegi } from '../../../../ortak/gantt/olcek.ts';
export type KokpitOlcegi = GanttOlcegi;

// --- yük ---
export interface GunYuku { acik: number; plan: number }
// Tezgâhın [a, b) aralığındaki açık saati ve plandaki işlerin o aralıktaki açık saati.
export function aralikYuku(cx: Derleme, isler: readonly KokpitIsi[], m: string, a: number, b: number): GunYuku {
  const M = cx.M[m];
  if (!M) return { acik: 0, plan: 0 };
  let plan = 0;
  for (const x of isler) if (x.m === m && !x.fason && x.C > a && x.S < b) plan += acikSaat(M.rw, Math.max(a, x.S), Math.min(b, x.C));
  return { acik: acikSaat(M.rw, a, b), plan };
}
export type YukSinifi = 'kapali' | 'hafif' | 'orta' | 'dolu' | 'asim';
export function yukSinifi(y: GunYuku): YukSinifi {
  if (y.acik <= 0) return 'kapali';
  const o = y.plan / y.acik;
  return o > 1 ? 'asim' : o > 0.85 ? 'dolu' : o > 0.5 ? 'orta' : 'hafif';
}
// Matrisin yük basamağı: boş gün renksizdir, %100 ve üstü tam doludur.
export type MatrisYuku = 'kapali' | 'bos' | 'hafif' | 'orta' | 'dolu' | 'tam';
export function matrisYuku(y: GunYuku): MatrisYuku {
  if (y.acik <= 0) return 'kapali';
  const o = y.plan / y.acik;
  return o <= 0.005 ? 'bos' : o < 0.5 ? 'hafif' : o < 0.85 ? 'orta' : o < 0.995 ? 'dolu' : 'tam';
}
export const yukYuzdesi = (y: GunYuku): number | null => (y.acik > 0 ? Math.round((y.plan / y.acik) * 100) : null);

// --- matris ---
export const MATRIS_GUNU = 14;
// Bundan kısa bekleme sıra sayılmaz (açık saat): vardiya arası ve taşıma payı bekleme diye gösterilmez.
export const BEKLEME_ESIGI = 4;
// 4233 D2: açılışta tahtanın başlayacağı an. Şimdi herhangi bir tezgâhın açık saatindeyse şimdi; değilse 7 gün içinde ilk açılan
// vardiyanın başı (gece ya da pazar açılan kişi boş kapalı zamanı görmez); açık saat bilinmiyorsa şimdi.
export function acilisAni(acik: Readonly<Record<string, readonly (readonly [number, number])[]>>, simdi: number): number {
  let ilk = Infinity;
  for (const W of Object.values(acik)) {
    for (const [a, b] of W) {
      if (b <= simdi) continue;
      if (a <= simdi) return simdi;
      if (a < ilk) ilk = a;
      break;
    }
  }
  return ilk <= simdi + 24 * 7 ? ilk : simdi;
}
export const acikSure = (W: readonly (readonly [number, number])[] | undefined, a: number, b: number): number => {
  if (b <= a) return 0;
  if (!W) return b - a;
  let s = 0;
  for (const [x, y] of W) { if (x >= b) break; s += Math.max(0, Math.min(b, y) - Math.max(a, x)); }
  return s;
};
// Adımın sırada beklediği aralık: emrin önceki plandaki adımı bitince (ilk adımda şimdi) başlar, adım başlayınca biter.
// acik: aralıkta adımın tezgâhının açık olduğu saat (eşik bununla ölçülür), sure: duvar saati (kişinin gördüğü bekleme).
// Plansız, başlamış ve fason adımda null: sıra beklemez.
export interface Bekleme { bas: number; son: number; acik: number; sure: number }
export function adimBeklemesi(m: KokpitModeli, e: KokpitEmri, k: number): Bekleme | null {
  const x = m.isler[e.adimlar[k]?.id ?? ''];
  if (!x || x.basladi || x.fason) return null;
  let bas = m.simdi;
  for (let j = 0; j < k; j++) { const C = adimSonu(m, e.adimlar[j]?.id ?? ''); if (C !== null) bas = Math.max(bas, C); }
  if (x.S <= bas) return null;
  return { bas, son: x.S, acik: acikSure(m.acik[x.m], bas, x.S), sure: x.S - bas };
}
// Emrin en çok bekleyen adımı (eşiği aşan); yoksa null.
export function enCokBekleyen(m: KokpitModeli, e: KokpitEmri): { k: number; tezgah: string; bekleme: Bekleme } | null {
  let en: { k: number; tezgah: string; bekleme: Bekleme } | null = null;
  e.adimlar.forEach((a, k) => {
    const b = adimBeklemesi(m, e, k), x = m.isler[a.id];
    if (b && x && b.acik >= BEKLEME_ESIGI && (!en || b.acik > en.bekleme.acik)) en = { k, tezgah: x.m, bekleme: b };
  });
  return en;
}
// Geç emirlerin en çok sıra beklediği tezgâh: beklemeleri tezgâh başına toplanır. Geç emir ya da eşiği aşan bekleme yoksa null.
export interface Darbogaz { tezgah: string; sure: number; emir: number }
export function darbogaz(m: KokpitModeli): Darbogaz | null {
  const t = new Map<string, { acik: number; sure: number; emirler: Set<string> }>();
  for (const e of m.emirler) {
    if (e.durum !== 'gec') continue;
    e.adimlar.forEach((a, k) => {
      const b = adimBeklemesi(m, e, k), x = m.isler[a.id];
      if (!b || !x || b.acik < BEKLEME_ESIGI) return;
      const s = t.get(x.m) ?? { acik: 0, sure: 0, emirler: new Set<string>() };
      s.acik += b.acik; s.sure += b.sure; s.emirler.add(e.id); t.set(x.m, s);
    });
  }
  let en: Darbogaz | null = null, enAcik = 0;
  for (const [tezgah, s] of t) if (s.acik > enAcik) { enAcik = s.acik; en = { tezgah, sure: s.sure, emir: s.emirler.size }; }
  return en;
}
// Emrin gün gün yeri (Akış düzeni): o gün süren adımlar (rotadaki sırasıyla), sırada beklediği gün, termin günü, terminden sonra süren gün.
export interface EmirGunu { adimlar: number[]; bekle: boolean; termin: boolean; sonra: boolean }
export function emirGunleri(m: KokpitModeli, e: KokpitEmri, gun = MATRIS_GUNU): EmirGunu[] {
  const beklemeler = e.adimlar.map((_, k) => { const b = adimBeklemesi(m, e, k); return b && b.acik >= BEKLEME_ESIGI ? { b, W: m.acik[m.isler[e.adimlar[k]?.id ?? '']?.m ?? ''] } : null; });
  const g0 = bugunBasi(m), terminGunu = e.termin === null ? null : Math.floor((e.termin - 0.01 - g0) / 24);
  return Array.from({ length: gun }, (_, g) => {
    const a = g0 + g * 24, b = a + 24;
    const adimlar: number[] = [];
    e.adimlar.forEach((ad, k) => { const x = m.isler[ad.id]; if (x && x.S < b && x.C > a) adimlar.push(k); });
    const bekle = adimlar.length === 0 && beklemeler.some((w) => w !== null && acikSure(w.W, Math.max(a, w.b.bas), Math.min(b, w.b.son)) >= 1);
    return { adimlar, bekle, termin: terminGunu === g, sonra: terminGunu !== null && g > terminGunu && e.bitis !== null && e.termin !== null && e.bitis > e.termin + 0.01 && a < e.bitis };
  });
}
// Tezgâhın o gününde (gun null: herhangi bir gün) işi olan emir mi (yük hücresi süzgeci).
export function tezgahGunundeMi(m: KokpitModeli, e: KokpitEmri, tezgah: string, gun: number | null): boolean {
  const g0 = bugunBasi(m);
  return e.adimlar.some((a) => { const x = m.isler[a.id]; return x !== undefined && satirKimligi(x) === tezgah && (gun === null || (x.S < g0 + (gun + 1) * 24 && x.C > g0 + gun * 24)); });
}

// --- taşıma ---
// Çeyrek saate yuvarlanır; şimdiden önce olamaz (sunucu geçmişe konan kilidi reddeder).
export const tasimaSaati = (S: number, simdi: number): number => Math.max(Math.ceil(simdi * 4 - 1e-9) / 4, Math.round(S * 4) / 4);
// Pay da taşınır (3791): kardeşinin üstüne bırakılırsa birleşir (3751), başka yere bırakılırsa yeri değişir. Tezgâhlar görünümünde kardeşler uzak satırlardadır, orada birleştirme sağ tık menüsündedir.
export const BIRLES_BOS = 'Biten pay taşınmaz; birleştirmek için kardeş payın üstüne bırakın';
export function tasinabilir(x: KokpitIsi): string | null {
  return x.bitti ? 'Biten iş taşınmaz' : x.fason ? 'Fason adım tahtadan taşınmaz' : null;
}
// Süren işi taşımadan önce söylenen: taşıma işi durdurur.
export const SUREN_TASIMA = 'Bu iş sürüyor. Taşırsanız durdurulmuş sayılır: yapılan kısım yerinde kalır, kalan adet yeni yerine planlanır.';

// Verilen andan sonraki ilk açık an; pencere bilinmiyorsa ya da kalmadıysa anın kendisi.
export function acigaOtur(W: readonly (readonly [number, number])[] | undefined, t: number): number {
  for (const [a, b] of W ?? []) if (b > t + 1e-9) return Math.max(a, t);
  return t;
}
// Tezgâhta verilen andan sonra süreye yeten ilk boşluk; başlangıç açık saate oturur. Süre duvar saatidir (kapalı saatleri taşımayı
// denetleyen sunucu önizlemesi hesaplar); burada yalnız denenecek yer seçilir.
export function ilkBosluk(m: KokpitModeli, tezgah: string, sure: number, baslangic: number, haric?: string): number {
  const dolu = Object.values(m.isler).filter((x) => x.m === tezgah && x.id !== haric && x.C > baslangic).sort((a, b) => a.S - b.S);
  const W = m.acik[tezgah];
  let t = acigaOtur(W, baslangic);
  for (const x of dolu) { if (x.S - t >= sure - 1e-9) break; t = acigaOtur(W, Math.max(t, x.C)); }
  return t;
}

// --- sorun turu ---
// planaAl dolu ise hamle taşıma değil plana almadır: değer emrin kimliğidir, isId emrin ilk adımıdır.
// adimlar (3229 a): plana almada ilk adımdan sonraki adımlar için kullanıcının seçtiği tezgâh ve / veya saat.
export interface AdimSecimi { tezgah?: string | undefined; baslangic?: number | undefined }
export interface TurAdayi { isId: string; tezgah: string; baslangic: number; planaAl?: string; adimlar?: { isId: string; tezgah?: string; baslangic?: number }[] }
// Sunucuya giden seçim listesi: ilk adım ayrı alanlarla gider, boş seçim ve emrin olmayan adımı gitmez; rota sırasıyla.
export function adimSecimleri(e: Pick<KokpitEmri, 'adimlar'>, sec: Readonly<Record<string, AdimSecimi>>): { isId: string; tezgah?: string; baslangic?: number }[] {
  return e.adimlar.slice(1).flatMap((a) => {
    const s = sec[a.id];
    if (!s || (s.tezgah === undefined && s.baslangic === undefined)) return [];
    return [{ isId: a.id, ...(s.tezgah === undefined ? {} : { tezgah: s.tezgah }), ...(s.baslangic === undefined ? {} : { baslangic: s.baslangic }) }];
  });
}
// Başlama saati seçenekleri: bugünden başlayarak yedi gün, iki saatte bir 06:00-22:00; geçmiş saat yok.
export function baslamaSaatleri(m: Pick<KokpitModeli, 'bas' | 'bugun' | 'simdi'>, gun = 7): number[] {
  const l: number[] = [], g0 = bugunBasi(m);
  for (let g = 0; g < gun; g++) for (let h = 6; h <= 22; h += 2) { const t = g0 + g * 24 + h; if (t >= m.simdi) l.push(t); }
  return l;
}
// Emrin taşınabilen bekleyen adımları için hamle adayları: aday tezgâhların her birinde, öncül adım bittikten sonraki en erken boşluk.
// Bugünkü yerinden erken olmayan aday hamle değildir; en çok öne alan başta. Sonucu (emrin yeni bitişi) sunucu önizlemesi verir; burada
// yalnız denenecek yerler seçilir. `isId` verilirse yalnız o adım (ayrıntıdaki seçenekler).
export function turAdaylari(m: KokpitModeli, e: KokpitEmri, isId: string | null = null, enCok = 3): TurAdayi[] {
  if (e.durum === 'plansiz') return planaAlAdaylari(m, e, enCok);
  const l: (TurAdayi & { kazanc: number })[] = [];
  let onceki = m.simdi;
  for (const adim of e.adimlar) {
    const x = m.isler[adim.id];
    if (!x) continue;
    if (x.pay === undefined && tasinabilir(x) === null && x.S > m.simdi && (isId === null || adim.id === isId)) {
      for (const tezgah of adim.adaylar) {
        if (fasonMu(tezgah)) continue;
        const baslangic = tasimaSaati(ilkBosluk(m, tezgah, x.C - x.S, onceki, x.id), m.simdi);
        if (baslangic < x.S - 0.25) l.push({ isId: x.id, tezgah, baslangic, kazanc: x.S - baslangic });
      }
    }
    onceki = Math.max(onceki, x.C);
  }
  return l.sort((a, b) => b.kazanc - a.kazanc).slice(0, enCok).map(({ isId: id, tezgah, baslangic }) => ({ isId: id, tezgah, baslangic }));
}
// Plansız emrin plana alma adayları: ilk adımın aday tezgâhlarında şimdiden sonraki ilk açık an. Boş yeri ve emrin bitişini sunucu
// önizlemesi verir (adımın süresi plana alınmadan bilinmez). Bir adımı planda olan emir tahtadan taşınır, plana alınmaz.
export function planaAlAdaylari(m: KokpitModeli, e: KokpitEmri, enCok = 3): TurAdayi[] {
  const ilk = e.adimlar[0];
  if (!ilk || e.adimlar.some((a) => m.isler[a.id])) return [];
  return ilk.adaylar.filter((t) => !fasonMu(t)).slice(0, enCok)
    .map((tezgah) => ({ isId: ilk.id, tezgah, baslangic: tasimaSaati(acigaOtur(m.acik[tezgah], m.simdi), m.simdi), planaAl: e.id }));
}
// Önizlemeden emrin yeni bitişi: taşınan ve itilen adımlar önizlemedeki, ötekiler bugünkü yerinde.
export function onizlemeBitisi(m: KokpitModeli, e: KokpitEmri, isler: readonly { isId: string; C: number }[]): number | null {
  const yeni = new Map(isler.map((x) => [x.isId, x.C]));
  let b: number | null = null;
  // Bölünmüş adımın bitişi son payın bitişidir; taşınan pay önizlemedeki yerinden sayılır.
  for (const a of e.adimlar) {
    const paylar = adimPaylari(m, a.id);
    const C = paylar.length === 0 ? (yeni.get(a.id) ?? undefined) : Math.max(...paylar.map((y) => yeni.get(y.id) ?? y.C));
    if (C === undefined) return null;
    b = b === null ? C : Math.max(b, C);
  }
  return b;
}

// --- yazı ---
// "2 gün 3 sa" (çeyrek saat duyarlı); işaret çağırandadır.
export function sureYaz(saat: number): string {
  const a = Math.round(Math.abs(saat) * 4) / 4, g = Math.floor(a / 24), s = Math.floor(a - g * 24), dk = Math.round((a - g * 24 - s) * 60);
  if (a < 0.01) return '0 dk';
  return [g ? `${String(g)} gün` : '', s ? `${String(s)} sa` : '', dk ? `${String(dk)} dk` : ''].filter(Boolean).join(' ');
}
// Kısmen planlı emir: adımlarının bir kısmı planda, bir kısmı dışarıda (motor yerleştiremedi ya da adım plan kurulduktan sonra geldi).
// Böyle emir plana alınmaz (sunucu "planda" der); eksik adımlarını yeniden planlama yerleştirir.
export const kismiPlanli = (m: Pick<KokpitModeli, 'isler'>, e: KokpitEmri): boolean => e.durum === 'plansiz' && e.adimlar.some((a) => m.isler[a.id] !== undefined);
export const eksikAdimlar = (m: Pick<KokpitModeli, 'isler'>, e: KokpitEmri): KokpitAdimi[] => e.adimlar.filter((a) => m.isler[a.id] === undefined);
// Planda yeri olmayan adımın nedeni: motor denediyse onun bildirdiği; denemediyse adım son planlamadan sonra gelmiştir.
const EKSIK_NEDENI = {
  aday: 'uygun tezgâh ya da fasoncu yok', oncul: 'önceki adım yerleşmedi', zaman: 'ufuk içinde tezgâh, vardiya, kaynak ya da malzeme yeri bulunamadı',
  ayarci: 'bu istasyonun açık saatlerinde ayarcı yok', cikarildi: 'emir plandan çıkarıldı; Yerleştir ile geri konur',
} as const;
// Sunucu adımın kendi eksiğini ölçtüyse cümle onunkidir (sonraki yazıya bağlanır, noktasız).
export function eksikNedeni(p: Pick<OkunanPlan, 'fail' | 'failNeden'> | null, id: string, nedenler?: ReadonlyMap<string, { neden: string }>): string {
  const n = p?.failNeden?.[id], kendi = nedenler?.get(id);
  if (kendi !== undefined && n?.kod !== 'cikarildi') return kendi.neden.replace(/\.$/, '');
  if (n?.tani) return zamanTanisiYazisi(n.tani);
  if (n?.ufukDisi) return 'önceki adım planlama süresinin dışına taşıyor; o bitmeden başlayamaz. Önceki adımın nedenine bakın.';
  if (n) return EKSIK_NEDENI[n.kod];
  return p?.fail.includes(id) ? EKSIK_NEDENI.zaman : 'son planlamada yoktu';
}
// Yerleşmeyen adımı tutan, planda yeri olan adım: öncül zinciri (3457: ufka taşan adımın ardılları) yerleşmiş ilk adıma kadar yürünür.
// Zincir yerleşmiş adıma varmazsa (öncül de yerleşmedi ya da neden öncül değil) null.
export function engelleyenAdim(p: Pick<OkunanPlan, 'failNeden'> | null, isler: Readonly<Record<string, unknown>>, id: string): string | null {
  const gorulen = new Set<string>();
  for (let n = p?.failNeden?.[id]; n?.kod === 'oncul' && n.oncul !== undefined && !gorulen.has(n.oncul); n = p?.failNeden?.[n.oncul]) {
    if (isler[n.oncul] !== undefined) return n.oncul;
    gorulen.add(n.oncul);
  }
  return null;
}
// Emirlerin ortak çıkarma hâli: yerleşmesi eksik olanların hepsi plandan çıkarıldıysa; biri yalnız yer bulamadıysa null.
export function cikarilma(l: readonly Pick<KokpitEmri, 'durum' | 'cikarildi'>[]): Cikarilma | null {
  const eksik = l.filter((e) => e.durum === 'plansiz');
  if (eksik.length === 0 || eksik.some((e) => e.cikarildi === undefined)) return null;
  return eksik.length < l.length || eksik.some((e) => e.cikarildi === 'kalan') ? 'kalan' : 'tam';
}
export const CIKARILMA_ADI: Readonly<Record<Cikarilma, string>> = { tam: 'Plandan çıkarıldı', kalan: 'Kalanı çıkarıldı' };
// Plansızın rozeti: planlamacının çıkardığı emir yer bulamayandan ayrı yazılır.
export const plansizAdi = (x: Cikarilma | null | undefined): string => (x ? CIKARILMA_ADI[x] : 'Plansız');
export function durumYazisi(e: KokpitEmri): string {
  if (e.durum === 'plansiz') return plansizAdi(e.cikarildi).toLocaleLowerCase('tr-TR');
  if (e.gecikme === null) return 'termin yok';
  return e.gecikme > 0.01 ? `${sureYaz(e.gecikme)} geç` : e.durum === 'risk' ? `termine ${sureYaz(-e.gecikme)}` : 'zamanında';
}

// --- 3B (kart 3208) ---
// Hücre: bir tezgâhın bir günü. Yük oranı açık saate göredir (1 = tam dolu); kapalı günde null. Durum, o gün o tezgâhta işi olan
// emirlerin en kötüsüdür (plansız emrin yerleşmiş adımı zamanında sayılmaz, riskli sayılır). Değişen: plandaki saatin taslakta yeri
// değişip henüz onaylanmamış kısmı (0-1; onaylı plan okunmadıysa null). Önce: aynı hücrenin onaylı plandaki yük oranı.
export type HucreDurumu = 'gec' | 'risk' | 'iyi';
export interface Hucre3B { tezgah: string; gun: number; yuk: number | null; durum: HucreDurumu | null; degisen: number | null; once: number | null; plan: number; acik: number }
export interface OnayliYer { m: string; S: number; C: number }
// Yeri değişen iş: onaylı planda yok, başka tezgâhta ya da çeyrek saatten çok kaymış ("Önce / sonra" ile aynı ölçü, motor/fark.ts).
export const yeriDegisti = (x: Pick<KokpitIsi, 'm' | 'S'>, a: OnayliYer | undefined): boolean => !a || a.m !== x.m || Math.abs(a.S - x.S) > 0.25;
const DURUM_AGIRLIGI: Record<HucreDurumu, number> = { iyi: 0, risk: 1, gec: 2 };

export function hucreler3B(m: KokpitModeli, cx: Derleme, once: Record<string, OnayliYer> | null, gun = MATRIS_GUNU): Hucre3B[][] {
  const isler = Object.values(m.isler);
  const durum = new Map(m.emirler.map((e) => [e.id, e.durum === 'gec' ? 'gec' : e.durum === 'iyi' ? 'iyi' : 'risk'] as const));
  const onayli: KokpitIsi[] = once === null ? [] : Object.entries(once).map(([id, a]) => ({ id, job: '', ad: '', m: a.m, S: a.S, C: a.C, basladi: false, fason: fasonMu(a.m), kilitli: false, sira: 0 }));
  return m.tezgahlar.filter((t) => !t.fason).map((t) => {
    const M = cx.M[t.id];
    return Array.from({ length: gun }, (_, g): Hucre3B => {
      const a = bugunBasi(m) + g * 24, b = a + 24;
      const y = aralikYuku(cx, isler, t.id, a, b);
      if (y.acik <= 0 || !M) return { tezgah: t.id, gun: g, yuk: null, durum: null, degisen: null, once: null, plan: 0, acik: 0 };
      let en: HucreDurumu | null = null, degisen = 0;
      for (const x of isler) {
        if (x.m !== t.id || x.fason || x.C <= a || x.S >= b) continue;
        const d = durum.get(x.job) ?? 'iyi';
        if (en === null || DURUM_AGIRLIGI[d] > DURUM_AGIRLIGI[en]) en = d;
        if (once !== null && yeriDegisti(x, once[x.id])) degisen += acikSaat(M.rw, Math.max(a, x.S), Math.min(b, x.C));
      }
      const o = once === null ? null : aralikYuku(cx, onayli, t.id, a, b);
      return { tezgah: t.id, gun: g, yuk: y.plan / y.acik, durum: en, degisen: once === null ? null : y.plan > 0 ? Math.min(1, degisen / y.plan) : 0, once: o === null ? null : o.plan / o.acik, plan: y.plan, acik: y.acik };
    });
  });
}

// Onaylı planda geç biten emir sayısı ("Önce / sonra"da geç emir önce → sonra). Adımı onaylı planda olmayan ya da terminsiz emir sayılmaz.
export function onayliGecSayisi(m: KokpitModeli, once: Record<string, OnayliYer>): number {
  return m.emirler.filter((e) => {
    if (e.termin === null || !e.adimlar.length) return false;
    let bitis = -Infinity;
    for (const a of e.adimlar) { const x = once[a.id]; if (!x) return false; bitis = Math.max(bitis, x.C); }
    return bitis > e.termin + 0.01;
  }).length;
}

// Ek mesai (3282 2a-2, 3282-7 b): vardiya dışı ek kapasite, operatörüyle. Kurallar sunucudakinin aynısıdır (sunucu taslak-kurallar.ts
// operatorSorunu ve ekMesaiUygula); burada seçenek listesini ve bütçe yazısını kurar, son söz sunucunundur.
type Nesne = Record<string, unknown>;
const nesneMi = (x: unknown): x is Nesne => typeof x === 'object' && x !== null && !Array.isArray(x);
const HAFTA_GUNLERI = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'] as const;
// Motorun varsayılan haftalık ek mesai bütçesi (saat); 0 sınırsız.
export const MESAI_HAFTA_VARSAYILAN = 8;
const saatDegeri = (x: unknown): number => { const [h, d] = String(x).split(':').map(Number); return (h ?? 0) + (d ?? 0) / 60; };
const tarihMs = (b: string): number => { const [y, a, g] = b.split('-').map(Number); return Date.UTC(y ?? 0, (a ?? 1) - 1, g ?? 1); };

export interface KokpitEkMesaisi { m: string; gun: number; vardiya: string; personel: string | null }
export const kokpitEkMesaileri = (c: PlanlamaCalismasi): KokpitEkMesaisi[] => c.ekMesai.flatMap((e) =>
  typeof e['m'] === 'string' && typeof e['gun'] === 'number' && Number.isInteger(e['gun']) && e['vardiya'] !== undefined && e['vardiya'] !== null
    ? [{ m: e['m'], gun: e['gun'], vardiya: String(e['vardiya']), personel: e['personel'] === undefined || e['personel'] === null ? null : String(e['personel']) }] : []);

// Adıma bildirilen uzama (3335-3b): çalışmanın w.adimEk'inde iş kimliğiyle durur (motor girdi.js stKur); iş kimliği → ek saat.
// Planlamacının durdurup kalanını taşıdığı (w.durdurulan) ve sunucunun hâlâ sürüyor dediği (gercek, bitişsiz) işler (3414-7 a).
export const DURDURMA_BEKLIYOR = 'terminalde durdurulmayı bekliyor';
export function durdurmaBekleyenler(c: PlanlamaCalismasi): ReadonlySet<string> {
  const v = (c.w as Record<string, unknown>)['durdurulan'], g = c['gercek'];
  const s = new Set<string>();
  if (typeof v !== 'object' || v === null || typeof g !== 'object' || g === null) return s;
  for (const id of Object.keys(v)) {
    const a = (g as Record<string, unknown>)[id];
    if (typeof a === 'object' && a !== null && (a as Record<string, unknown>)['S'] != null && (a as Record<string, unknown>)['C'] == null) s.add(id);
  }
  return s;
}
export function adimEkleri(c: PlanlamaCalismasi): Record<string, number> {
  const v = (c.w as Record<string, unknown>)['adimEk'], s: Record<string, number> = {};
  if (typeof v !== 'object' || v === null) return s;
  for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
    const n = typeof e === 'object' && e !== null ? (e as Record<string, unknown>)['ekSaat'] : null;
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) s[id] = n;
  }
  return s;
}
// Adıma bildirilen bekleme (3335-3c): çalışmanın w.adimBekle'sinde iş kimliğiyle durur; adım kadar'dan (plan ekseninde saat) önce başlamaz.
// Geçmişte kalan kayıt motor için de etkisizdir, gösterilmez.
export type BeklemeNedeni = 'malzeme' | 'kisi';
// ust: bekleme adımın kendi kaydı değil, bölündüğü üst emrin kaydıysa o emrin kimliği.
export interface AdimBeklemesi { kadar: number; neden: BeklemeNedeni; ust?: string }
export const BEKLEME_ADI: Record<BeklemeNedeni, string> = { malzeme: 'malzeme yok', kisi: 'kişi yok' };
export function adimBeklemeleri(c: PlanlamaCalismasi, simdi: number): Record<string, AdimBeklemesi> {
  const v = (c.w as Record<string, unknown>)['adimBekle'], s: Record<string, AdimBeklemesi> = {};
  if (typeof v !== 'object' || v === null) return s;
  for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
    if (typeof e !== 'object' || e === null) continue;
    const { kadar, neden } = e as Record<string, unknown>;
    if (typeof kadar === 'number' && Number.isFinite(kadar) && kadar > simdi && (neden === 'malzeme' || neden === 'kisi')) s[id] = { kadar, neden };
  }
  return s;
}
// 3511: emir bölününce üst emrin adımına bildirilen bekleme partinin aynı adımında da geçerlidir; motor partiyi ona göre dizer (motor girdisi
// ustBeklemesiUygula, kural aynıdır). Partinin kendi beklemesi varsa o geçer; en yakın üst emrin kaydı okunur; biten ya da iptal üst emir
// atlanır; üst emrin biten ya da başlamış adımının kaydı geçmez (neden kalkmıştır), partinin biten ya da başlamış adımına da yazılmaz.
export function ustBeklemeleri(
  kendi: Readonly<Record<string, AdimBeklemesi>>, emirler: unknown, biten: Bitenler, m: Pick<KokpitModeli, 'isler' | 'emirler'>,
): Record<string, AdimBeklemesi> {
  const s: Record<string, AdimBeklemesi> = { ...kendi };
  const orders = nesneMi(emirler) && Array.isArray(emirler['orders']) ? (emirler['orders'] as unknown[]) : [];
  const ust = new Map<string, string>();
  for (const o of orders) if (nesneMi(o) && o['parentId'] != null && o['parentId'] !== '') ust.set(String(o['id']), String(o['parentId']));
  const kapali = (id: string): boolean => biten.adim.has(id) || m.isler[id]?.basladi === true;
  for (const e of ust.size ? m.emirler : []) {
    const gorulen = new Set([e.id]);
    for (let p = ust.get(e.id); p !== undefined && !gorulen.has(p); p = ust.get(p)) {
      gorulen.add(p);
      if (biten.siparis.has(p)) continue;
      for (const [id, b] of Object.entries(kendi)) {
        if (!id.startsWith(`${p}.`) || kapali(id)) continue;
        const hedef = `${e.id}.${id.slice(p.length + 1)}`;
        if (s[hedef] === undefined && !kapali(hedef)) s[hedef] = { kadar: b.kadar, neden: b.neden, ust: p };
      }
    }
  }
  return s;
}
// Beklemenin kaynağı üst emirse satırın sonuna yazılır. Emir no ek almayan kalıpta durur: no rakamla biter, ek her rakamda değişirdi.
export const ustEmirNotu = (m: Pick<KokpitModeli, 'emirler'>, b: AdimBeklemesi): string =>
  (b.ust === undefined ? '' : ` · üst emirden (${m.emirler.find((e) => e.id === b.ust)?.no ?? b.ust})`);
// 3512: adım ortasından bölünen parti (kol: { n, m }) rotanın yalnız n+1..m-1 yerlerini işler; öncesini üst emir partinin adediyle
// birlikte yapar, parti m. yerde üst emre katılır. Kokpit kolun yalnız kendi adımlarını gösterir; eksik adım "kayboldu" diye okunmasın ve
// geç kalan üst emrin nedeni bulunabilsin diye bağ iki yerde yazılır: partinin satırında (emir) ve üst emrin katılma adımında (adim,
// partinin son adımı bitmediyse). Aralık ve adımın sahibi motor girdisiyle aynı kuraldır (girdi.js kolAraligi, tmiBitenler): sahip, o yeri
// kendi işleyen en yakın üst emirdir. Emir no ek almayan kalıpta durur (ustEmirNotu). partiler: bağı kurulan kolların kimlikleri.
export interface KolNotlari { emir: Record<string, string>; adim: Record<string, string>; partiler: ReadonlySet<string> }
export function kolNotlari(m: Pick<KokpitModeli, 'emirler'>, D: Pick<PlanlamaCalismasi['D'], 'siparisler' | 'urunler'>, emirler: unknown): KolNotlari {
  const y = { emir: {} as Record<string, string>, adim: {} as Record<string, string>, partiler: new Set<string>() };
  const orders = nesneMi(emirler) && Array.isArray(emirler['orders']) ? (emirler['orders'] as unknown[]) : [];
  const ust = new Map<string, string>(), aralik = new Map<string, { n: number; m: number }>();
  for (const o of orders) if (nesneMi(o) && o['parentId'] != null && o['parentId'] !== '') ust.set(String(o['id']), String(o['parentId']));
  const rotaOf = (id: string) => { const s = D.siparisler.find((x) => x.id === id); return s && !s['dugum'] ? D.urunler.find((u) => u.id === s.urun)?.rota ?? [] : []; };
  for (const o of orders) {
    if (!nesneMi(o) || !ust.has(String(o['id'])) || !nesneMi(o['kol'])) continue;
    const n = Number(o['kol']['n']), k = Number(o['kol']['m']);
    if (Number.isInteger(n) && Number.isInteger(k) && n >= 0 && k - n >= 2 && k <= rotaOf(String(o['id'])).length + 1) aralik.set(String(o['id']), { n, m: k });
  }
  const sahip = (id: string, yer: number): string => {
    const gorulen = new Set([id]);
    let p = ust.get(id) ?? id;
    for (;;) {
      const a = aralik.get(p), u = ust.get(p);
      if (!a || (yer > a.n && yer < a.m) || u === undefined || gorulen.has(u)) return p;
      gorulen.add(p); p = u;
    }
  };
  const no = (id: string): string => m.emirler.find((e) => e.id === id)?.no ?? id;
  const bekleyen: Record<string, string[]> = {};
  for (const [id, a] of aralik) {
    const rota = rotaOf(id), ad = (yer: number): string => adimAdi(rota, yer - 1);
    const l: string[] = [];
    if (a.n >= 1) l.push(`${a.n === 1 ? `${ad(1)} adımını` : `İlk ${String(a.n)} adımı`} üst emir (${no(sahip(id, a.n))}) yapar; bu parti ${ad(a.n + 1)} adımından başlar.`);
    if (a.m <= rota.length) {
      const u = sahip(id, a.m);
      l.push(`${ad(a.m - 1)} adımından sonra üst emre (${no(u)}) katılır; ${ad(a.m)} adımından itibaren üst emirle sürer.`);
      const son = `${id}.${rota[a.m - 2]?.k ?? ''}`;
      if (m.emirler.find((e) => e.id === id)?.adimlar.some((x) => x.id === son)) (bekleyen[`${u}.${rota[a.m - 1]?.k ?? ''}`] ??= []).push(no(id));
    }
    if (l.length) { y.emir[id] = l.join(' '); y.partiler.add(id); }
  }
  for (const [adim, l] of Object.entries(bekleyen)) y.adim[adim] = `bekliyor: parti ${l.join(', ')}`;
  return y;
}
// Bitişi planlı duruşların okunduğu pencerenin ötesinde kalan emir: oradaki duruşlar hesaba girmediği için bitiş olduğundan erken görünebilir.
// Ufku aşan her emirde değil, yalnız bu emirlerde söylenir. Pencerenin sonu bilinmiyorsa (duruşlar hiç okunmadı) söylenmez.
export const DURUS_OKUNMADI = 'Bitiş bir yıldan ileride; o tarihlerdeki planlı duruşlar hesaba katılmadı, bitiş daha geç olabilir.';
export const durusOkunmadi = (m: Pick<KokpitModeli, 'durusSonu'>, e: Pick<KokpitEmri, 'bitis'>): boolean =>
  m.durusSonu != null && e.bitis !== null && e.bitis > m.durusSonu;
export const adimEkYazisi = (saat: number): string => `+${String(Math.round(saat * 100) / 100).replace('.', ',')} sa`;
// Adımın satırındaki bekleme ve uzama yazıları; adımı listeleyen her düzen aynı cümleyi kurar.
export const adimBeklemeYazisi = (m: Pick<KokpitModeli, 'emirler'>, b: AdimBeklemesi, zaman: (t: number) => string): string =>
  `bekliyor: ${BEKLEME_ADI[b.neden]}, ${zaman(b.kadar)}'e kadar${ustEmirNotu(m, b)}`;
export const adimUzamaYazisi = (saat: number): string => `uzadı ${adimEkYazisi(saat)}`;
// Ağaçta adım alt satırının başlığı; açık emrin not satırı adımı aynı yazıyla anar.
export const agacAdimBasligi = (i: number, a: Pick<KokpitAdimi, 'ad'>): string => `${String(i + 1)}. ${a.ad}`;
// 4293-2: kişinin Adım Durumu'nda yazdığı son durum emrin notlarının ilk satırıdır. Kısa ve tek satır: uzun not kesilir; tamamı ve seçilen
// neden Adım Durumu'nda ve emir sayfasındadır (nedenin adı Üretim Emirleri ekranının sözlüğündedir, plan onu ithal edemez: ADR 0006 katı).
export const SON_DURUM_KISA = 80;
export interface SonDurumNotu { metin: string; kim: string | null; zaman: string }
export function sonDurumYazisi(s: SonDurumNotu): string {
  const metin = s.metin.length > SON_DURUM_KISA ? `${s.metin.slice(0, SON_DURUM_KISA - 1).trimEnd()}…` : s.metin;
  return `Son durum: ${metin} · ${s.kim ?? 'kişi'} ${s.zaman}`;
}
// Emir düzeyindeki notlar: önce kişinin yazdığı son durum (anahtar emir kimliği), sonra bitişin erken görünebileceği, sonra bölünen partinin bağı.
export const emirNotlari = (
  m: Pick<KokpitModeli, 'durusSonu'>, e: Pick<KokpitEmri, 'id' | 'bitis'>, kol?: Pick<KolNotlari, 'emir'>, sonDurum?: Readonly<Record<string, string>>,
): string[] =>
  [...(sonDurum?.[e.id] !== undefined ? [sonDurum[e.id]!] : []), ...(durusOkunmadi(m, e) ? [DURUS_OKUNMADI] : []), ...(kol?.emir[e.id] !== undefined ? [kol.emir[e.id]!] : [])];
// Ağaçta açılan emrin not satırı. Adım alt satırının başlığı dar ve tek satırdır, not oraya sığmaz: adımın notları emrin notlarının
// ardından adımın başlığıyla anılarak yazılır, aynı adımınkiler tek satırda birleşir. Koşullar adımı listeleyen düzenlerle aynıdır.
export interface AdimNotlari { kol?: Pick<KolNotlari, 'emir' | 'adim'>; adimBekle?: Readonly<Record<string, AdimBeklemesi>>; adimEk?: Readonly<Record<string, number>>; sonDurum?: Readonly<Record<string, string>> }
export function agacNotlari(m: Pick<KokpitModeli, 'durusSonu' | 'isler' | 'emirler'>, e: Pick<KokpitEmri, 'id' | 'bitis' | 'adimlar'>, n: AdimNotlari, zaman: (t: number) => string): string[] {
  return [...emirNotlari(m, e, n.kol, n.sonDurum), ...e.adimlar.flatMap((a, i) => {
    const x = m.isler[a.id];
    if (!x) return [];
    const l = [
      ...(!x.basladi && n.adimBekle?.[a.id] !== undefined ? [adimBeklemeYazisi(m, n.adimBekle[a.id]!, zaman)] : []),
      ...(!x.basladi && n.kol?.adim[a.id] !== undefined ? [n.kol.adim[a.id]!] : []),
      ...(n.adimEk?.[a.id] !== undefined ? [adimUzamaYazisi(n.adimEk[a.id]!)] : []),
    ];
    return l.length ? [`${agacAdimBasligi(i, a)}: ${l.join(' · ')}`] : [];
  })];
}

// Vardiyanın adı yoksa saatleri ("16:00–24:00"); çalışmada yoksa kimliği.
export function vardiyaAdi(c: PlanlamaCalismasi, id: string, gun?: number): string {
  const v = vardiyaTanimi(c.D, id, gun);
  if (!v) return id;
  return typeof v['ad'] === 'string' && v['ad'] !== '' ? v['ad'] : `${String(v['bas'] ?? '')}–${String(v['bit'] ?? '')}`;
}
export function mesaiTakvimi(c: PlanlamaCalismasi) {
  const D = c.D as unknown as Nesne;
  const b = nesneMi(D['meta']) && typeof D['meta']['baslangic'] === 'string' ? D['meta']['baslangic'] : '1970-01-01';
  const taban = tarihMs(b);
  const gunOf = (x: unknown): number | null =>
    typeof x === 'number' ? Math.floor(x / 24) : typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? Math.floor((tarihMs(x.slice(0, 10)) - taban) / 86_400_000) : null;
  const tatil = new Set((Array.isArray(D['tatiller']) ? D['tatiller'] : []).map(gunOf));
  const donem = donemSecici(D);
  const vardiyalari = (d: number): string[] => {
    if (tatil.has(d)) return [];
    const { calismaGunleri } = gununDuzeni(D, donem(d));
    const cg = nesneMi(calismaGunleri) ? calismaGunleri : {};
    const l = cg[HAFTA_GUNLERI[(new Date(taban + d * 86_400_000).getUTCDay() + 6) % 7]!];
    return Array.isArray(l) ? l.map(String) : [];
  };
  const vardiya = (d: number, id: string): Nesne | null => gununVardiyalari(c.D, d).find((v) => String(v['id']) === id) ?? null;
  const pencere = (d: number, id: string): [number, number] | null => {
    const v = vardiya(d, id);
    if (v === null) return null;
    const a = d * 24 + saatDegeri(v['bas']);
    let z = d * 24 + saatDegeri(v['bit']);
    if (z <= a) z += 24;
    return [a, z];
  };
  const netSaat = (d: number, id: string): number => {
    const v = vardiya(d, id);
    if (v === null) return 0;
    const a = saatDegeri(v['bas']);
    let z = saatDegeri(v['bit']);
    if (z <= a) z += 24;
    let h = z - a;
    for (const mo of Array.isArray(v['molalar']) ? v['molalar'] : []) {
      if (!nesneMi(mo)) continue;
      let x = saatDegeri(mo['bas']), y = saatDegeri(mo['bit']);
      if (x < a) x += 24;
      if (y <= x) y += 24;
      h -= Math.max(0, Math.min(y, z) - Math.max(x, a));
    }
    return Math.max(0, h);
  };
  const haftaNo = (gun: number): number => Math.floor((gun + (new Date(taban).getUTCDay() + 6) % 7) / 7);
  const devamsiz = new Set((Array.isArray(D['devamsizlik']) ? D['devamsizlik'] : []).flatMap((x) => (nesneMi(x) ? [`${String(x['personel'])}@${String(gunOf(x['gun']))}`] : [])));
  return { vardiyalari, pencere, netSaat, haftaNo, devamsiz, kisiVardiyasi: (d: number, p: Personel): string => kisiVardiyasi(donem(d), p) };
}

export function operatorSorunu(c: PlanlamaCalismasi, e: { tezgah: string; gun: number; vardiya: string; personel: string }): string | null {
  const p = (c.D.personel ?? []).find((x) => String(x.id) === e.personel);
  if (!p) return 'Operatör çalışmanın personelinde yok.';
  const t = c.D.tezgahlar.find((x) => x.id === e.tezgah);
  const makineler = Array.isArray(p['makineler']) ? (p['makineler'] as unknown[]).map(String) : [], gruplar = (p.gruplar ?? []).map(String);
  if (!makineler.includes(e.tezgah) && !(t?.grup !== undefined && gruplar.includes(String(t.grup)))) return 'Operatör bu tezgâhı çalıştırmıyor.';
  const k = mesaiTakvimi(c);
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
  if (kokpitEkMesaileri(c).some((x) => x.personel === e.personel && x.gun === e.gun && x.vardiya === e.vardiya)) return 'Operatör o gün ve vardiyada başka bir ek mesaide.';
  return null;
}

// O tezgâh, gün ve vardiyada seçilebilen operatörler; boşsa ilk kişinin nedeni (kimse yoksa çalışmanın personeli boştur).
export function uygunOperatorler(c: PlanlamaCalismasi, e: { tezgah: string; gun: number; vardiya: string }): { kisiler: { id: string; ad: string }[]; neden: string | null } {
  const l = c.D.personel ?? [];
  const nedenler = l.map((p) => operatorSorunu(c, { ...e, personel: String(p.id) }));
  const kisiler = l.filter((_, i) => nedenler[i] === null).map((p) => ({ id: String(p.id), ad: p.ad ?? String(p.id) }));
  if (kisiler.length) return { kisiler, neden: null };
  const sayac = new Map<string, number>();
  for (const n of nedenler) if (n !== null) sayac.set(n, (sayac.get(n) ?? 0) + 1);
  const en = [...sayac.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { kisiler, neden: en === undefined ? 'Çalışmada operatör yok.' : `Uygun operatör yok: ${en.charAt(0).toLocaleLowerCase('tr')}${en.slice(1)}` };
}

// Günün haftasındaki ek mesai (saat) ve bütçe; bütçe null ise sınırsız.
export function mesaiButcesi(c: PlanlamaCalismasi, gun: number): { kullanilan: number; sinir: number | null; vardiyaSaati: (v: string) => number } {
  const t = mesaiTakvimi(c);
  const ham = c.param['mesaiHafta'];
  const s = ham === undefined || ham === null ? MESAI_HAFTA_VARSAYILAN : Number(ham);
  const h = t.haftaNo(gun);
  const kullanilan = kokpitEkMesaileri(c).filter((x) => t.haftaNo(x.gun) === h).reduce((a, x) => a + t.netSaat(x.gun, x.vardiya), 0);
  return { kullanilan, sinir: Number.isFinite(s) && s > 0 ? s : null, vardiyaSaati: (v) => t.netSaat(gun, v) };
}

// 3330 a: bitmemiş fason adımın açık satın alma siparişindeki firma tarihi satırda yazar. Kök emrin adımında tarih ve sipariş numarası
// sunucunun emir okumasındadır (opYer; numara Satın Alma'yı göremeyene null gelir), çok katmanlı emrin alt düğümünde yalnız tarih vardır
// (dugumFirma). Plan dönüşü o günün sabahına sabitler; elle girilmiş dönüş termini farklıysa ikisi de yazar. bugun: tesisin günü.
// gun: firma tarihinin 'GG.AA' yazısı; planın dönüş günüyle kıyaslanır (plan tarih girilmeden önce dizildiyse farklıdır).
// an: firma tarihinin planın eksenindeki saati (o günün 08:00'i).
export interface FirmaYazisi { yazi: string; gecti: boolean; gun: string; an: number | null; elle: { gun: string | null; an: number | null } | null }
const gunAy = (t: string): string => `${t.slice(8, 10)}.${t.slice(5, 7)}`;
// Adım kimliğiyle firma tarihi ('GGGG-AA-GG') ve siparişin numarası; siparişi ya da tarihi olmayan adım haritada yoktur.
export function firmaSiparisleri(c: PlanlamaCalismasi, emirler: unknown): Record<string, { tarih: string; no: string | null }> {
  const y: Record<string, { tarih: string; no: string | null }> = {};
  const yer = nesneMi(emirler) && nesneMi(emirler['opYer']) ? emirler['opYer'] : {};
  const urun = new Map(c.D.urunler.map((u) => [u.id, u]));
  for (const s of c.D.siparisler) {
    const dugum = s['dugum'] ? (nesneMi(s['dugumFirma']) ? s['dugumFirma'] : {}) : null;
    (urun.get(s.urun)?.rota ?? []).forEach((a, i) => {
      const kok = dugum ? null : yer[`${s.id}|root|${String(i + 1)}`];
      const fs = nesneMi(kok) && nesneMi(kok['fasonSiparis']) ? kok['fasonSiparis'] : null;
      const tarih = dugum ? dugum[a.k] : fs?.['tarih'];
      if (typeof tarih !== 'string' || tarih.length < 10) return;
      y[`${s.id}.${a.k}`] = { tarih, no: typeof fs?.['siparisNo'] === 'string' ? fs['siparisNo'] : null };
    });
  }
  return y;
}
export function firmaYazilari(c: PlanlamaCalismasi, emirler: unknown, bugun: string): Record<string, FirmaYazisi> {
  const elle = nesneMi(c.D['fasonTermin']) ? c.D['fasonTermin'] : {}, bas = c.D.meta?.baslangic;
  return Object.fromEntries(Object.entries(firmaSiparisleri(c, emirler)).map(([id, { tarih, no }]): [string, FirmaYazisi] => {
    const e = elle[id], elleTermin = typeof e === 'string' ? e : null, elleGun = elleTermin !== null && elleTermin.slice(0, 10) !== tarih ? gunAy(elleTermin.slice(0, 10)) : null;
    const an = (gun: string, saat: number) => (bas === undefined ? null : (Date.parse(gun.slice(0, 10)) - Date.parse(bas.slice(0, 10))) / 3_600_000 + saat);
    return [id, {
      yazi: elleGun !== null ? `Firma ${gunAy(tarih)} · elle ${elleGun}` : `Firma tarihi ${gunAy(tarih)}${no !== null ? ` · sipariş ${no}` : ''}`,
      gecti: tarih < bugun, gun: gunAy(tarih), an: an(tarih, 8),
      elle: elleTermin === null ? null : { gun: elleGun, an: an(elleTermin, Number(elleTermin.slice(11, 13)) + Number(elleTermin.slice(14, 16)) / 60) },
    }];
  }));
}
// Fason satırının yazısı. Dönüş, çıkıştan en az bir saat sonra değilse tutamaz: plan sipariş gününü, o tutmuyorsa elle girilen günü, o da
// tutmuyorsa fasonun kendi süresini sayar (motorun kuralıyla aynı: kancalar.js siparisDonusu). Firmadaki parça sipariş gününde de dönebilir: plan
// dönüşü o güne koyduysa gün tutar. eski: plan firma tarihi girilmeden dizilmiş.
export function firmaSatiri(f: FirmaYazisi, x: { S: number; donusGunu: string } | undefined): { yazi: string; tutmuyor: boolean; eski: boolean } {
  const tutar = (an: number | null): boolean => x === undefined || an === null || an >= x.S + 1;
  const tutmuyor = f.gecti || !(tutar(f.an) || x?.donusGunu === f.gun), elle = f.elle !== null && tutar(f.elle.an);
  if (!tutmuyor) {
    const eski = x !== undefined && x.donusGunu !== f.gun;
    return { yazi: `${f.yazi}${f.elle?.gun ? ', plan firma tarihine göre' : ''}${eski ? ' · plan güncellenince dönüş bu güne kayar' : ''}`, tutmuyor, eski };
  }
  const dayanak = f.elle === null || x === undefined ? '' : elle ? ', plan elle girilen güne göre' : ', plan fasonun kendi süresine göre';
  return { yazi: `${f.yazi} · ${f.gecti ? 'firma tarihi geçti' : 'siparişteki dönüş günü yetişmiyor'}${dayanak}`, tutmuyor, eski: false };
}

// --- 3681: bölünmüş adımın payları ---
// Çubuk ve tablo yazısı: "1/2 · 15 adet"; dar yerde yalnız "1/2". Bölünmemiş işte null.
export const payYazisi = (x: Pick<KokpitIsi, 'pay'>, dar = false): string | null => (x.pay ? (dar ? `${String(x.pay.no)}/${String(x.pay.n)}` : `${String(x.pay.no)}/${String(x.pay.n)} · ${String(x.pay.adet)} adet`) : null);
// Payın ilerlemesi: sayılan/adet; sayım bilinmiyorsa null (sıfır uydurulmaz).
export const payIlerlemeYazisi = (x: Pick<KokpitIsi, 'pay'>): string | null => (x.pay?.sayilan !== undefined ? `${String(x.pay.sayilan)}/${String(x.pay.adet)}` : null);
export const payNedeni = (x: Pick<KokpitIsi, 'pay'>): string | null => (x.pay ? (x.pay.elle ? 'elle bölündü' : 'rotada paralel böl') : null);
// Seçili adımın başka satırlardaki payları: tezgâh görünümünde satır başlığı "N pay aşağıda / yukarıda" yazar.
export function payYonleri(m: Pick<KokpitModeli, 'isler'>, adim: string | null, satirSirasi: readonly string[], satir: string): { asagi: number; yukari: number; satirlar: string[] } {
  const ben = satirSirasi.indexOf(satir), n = { asagi: 0, yukari: 0, satirlar: [] as string[] };
  if (adim === null || ben < 0) return n;
  for (const y of adimPaylari(m, adim)) {
    const kimlik = satirKimligi(y), k = satirSirasi.indexOf(kimlik);
    if (k > ben) n.asagi++; else if (k >= 0 && k < ben) n.yukari++;
    if (k >= 0 && k !== ben && !n.satirlar.includes(kimlik)) n.satirlar.push(kimlik);
  }
  return n;
}

// --- 3751: bölünmüş adımın paylarını birleştirme (tahtada bırakma, sağ tık menüsü, telefonda alt sayfa) ---
// Kural Planda böl panelindekiyle aynıdır (ElleBol secilenleriBirlestir): adetler toplanır, hedef pay kendi tezgâhında kalır, öteki paylar aynen
// kalır; komutta saat yoktur, yeri sistem seçer (3488 c). Başlamış adımda çalışan pay (1. pay) ve sayımı olan pay yalnız hedef olabilir: böyle
// pay sürüklenip başkasına bırakılırsa hedef o olur; ikisi de böyleyse birleşmez. Tek pay kalırsa bölme kalkar (elle-bol-sil): o durumda tezgâhı
// sunucu seçer (çalışan tezgâh, yoksa plandaki ilk pay), hedefinki korunmaz.
export interface PayBirlesmesi {
  kaynak: string; hedef: string; adet: number; kalan: number; komut: TaslakKomutu | null;
  // Onay çubuğunun cümlesi ("60 + 20 = 80 adet · TZ1 tezgâhında kalır · 2 pay kalır"); hata varsa hata.
  cumle: string; hata: string | null;
  // Sürüklenen pay kilitli olduğu için hedef o oldu.
  dondu: boolean;
}
export const IKI_KILITLI = 'İki pay da çalışıyor ya da sayımı var; birleşmez. "Bölmeyi yönet"te "Kalanı birleştir"i kullanın.';
export function payBirlesmesi(m: Pick<KokpitModeli, 'isler' | 'tezgahlar'>, kaynakId: string, hedefId: string | 'hepsi'): PayBirlesmesi {
  const red = (hata: string): PayBirlesmesi => ({ kaynak: kaynakId, hedef: hedefId, adet: 0, kalan: 0, komut: null, cumle: hata, hata, dondu: false });
  const k = m.isler[kaynakId];
  if (!k?.pay) return red('Pay planda yok; plan değişmiş olabilir.');
  const adim = adimKimligi(k), paylar = adimPaylari(m, adim), ana = m.isler[adim];
  if (paylar.length < 2 || !ana) return red('Adım bölünmüş değil.');
  const baslamis = ana.basladi && ana.bitti !== true;
  const kilitli = (y: KokpitIsi): boolean => baslamis && (y.id === adim || (y.pay?.sayilan ?? 0) > 0);
  let secili: KokpitIsi[], hedef: KokpitIsi, dondu = false;
  if (hedefId === 'hepsi') {
    const kil = paylar.filter(kilitli);
    if (kil.length > 1) return red(IKI_KILITLI);
    secili = paylar; hedef = kil[0] ?? k;
  } else {
    const h = paylar.find((y) => y.id === hedefId);
    if (!h || h.id === k.id) return red('Yalnız aynı adımın başka payına bırakılır.');
    if (kilitli(k) && kilitli(h)) return red(IKI_KILITLI);
    secili = [k, h]; dondu = kilitli(k); hedef = dondu ? k : h;
  }
  const adet = secili.reduce((t, y) => t + (y.pay?.adet ?? 0), 0);
  const kalanlar = paylar.filter((y) => y === hedef || !secili.includes(y));
  const kod = (id: string): string => m.tezgahlar.find((t) => t.id === id)?.kod ?? id;
  const komut: TaslakKomutu = kalanlar.length >= 2
    ? { tur: 'elle-bol', isId: adim, paylar: kalanlar.map((y) => ({ adet: y === hedef ? adet : y.pay?.adet ?? 0, tezgah: y.m })) }
    : { tur: 'elle-bol-sil', isId: adim };
  const toplam = `${secili.map((y) => String(y.pay?.adet ?? 0)).join(' + ')} = ${String(adet)} adet`;
  const sonuc = kalanlar.length >= 2
    ? ` · ${kod(hedef.m)} tezgâhında kalır · ${String(kalanlar.length)} pay kalır${k.pay.elle ? '' : ' · rotadaki paralel bölme elle bölmeye döner'}`
    : ' · tek pay kalır, bölme kalkar; yerini sistem seçer';
  const not = dondu ? ` · ${kod(k.m)} çalıştığı ya da sayımı olduğu için hedef odur` : '';
  return { kaynak: kaynakId, hedef: hedef.id, adet, kalan: kalanlar.length, komut, cumle: `${toplam}${sonuc}${not}`, hata: null, dondu };
}
// Payın kısa adı: "Pay 2/3 · TZ2 · 20 adet".
export const payAdi = (m: Pick<KokpitModeli, 'tezgahlar'>, y: KokpitIsi): string => `Pay ${payYazisi(y, true) ?? ''} · ${m.tezgahlar.find((t) => t.id === y.m)?.kod ?? y.m} · ${String(y.pay?.adet ?? 0)} adet`;
