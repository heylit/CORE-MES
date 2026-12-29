import { ARKON_SEKME_KAPILARI } from '#paylasilan/arkon-sekmeleri.ts';
import {
  PAKET_DURUMLARI, type BakimBolumu, type HazirlikBolumu, type IS_DIKKATLERI, type MAKINE_DIKKATLERI, type MakineBolumu, type PanoIsi,
  type PanoMakineDurumu, type SapmaBolumu,
} from '#paylasilan/sozlesme/uretim-panosu.ts';
import type { HazirlikMaddesi, TerminalEtkisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import type { PanoBolumleri } from '#paylasilan/uretim-hedefi.ts';
import type { TakipAdimOkumasi } from '../uretim-emirleri/disari.ts';
import { adimDurumu } from './is-takibi-kurallar.ts';
import { acilanPaketler, araliklariBirlestir, kesisimDakika, terminaldeMi } from './kurallar.ts';

// 4714: Üretim'in tek panosunun saf kuralları. Sayılar sahibi modüllerden gelir; burada yalnız birleştirilir, sıralanır ve sayılır.
const kapi = (k: { islem: string; veya: readonly string[] }): readonly string[] => [k.islem, ...k.veya];

// Bölümü açan işlemler: bugünkü ekranının kapısı. Hazırlık bölümünü, eksik maddeyi geçebilen müdürler de okur (4965): yazma yolları ve
// Hazırlık sayfası kendi kapılarıyla kapalı kalır.
export const PANO_BOLUM_ISLEMLERI = {
  pano: kapi(ARKON_SEKME_KAPILARI.pano), sapma: kapi(ARKON_SEKME_KAPILARI.anomali),
  hazirlik: [...kapi(ARKON_SEKME_KAPILARI['hazirlik-isler']), 'uretim-emirleri.hazirlik-muaf'], bakim: kapi(ARKON_SEKME_KAPILARI.bakim),
} as const satisfies Readonly<Record<string, readonly string[]>>;
export type PanoBolumu = keyof typeof PANO_BOLUM_ISLEMLERI;
export const bolumAcikMi = (bolum: PanoBolumu, islemler: readonly string[]): boolean => PANO_BOLUM_ISLEMLERI[bolum].some((i) => islemler.includes(i));

/* ---------------- Yer: istasyon ve makine kodundan ---------------- */
export interface PanoYerleri { istasyonlar: ReadonlyMap<string, number>; makineler: ReadonlyMap<string, { id: number; istasyonId: number }>; istasyonMakineleri: ReadonlyMap<number, readonly number[]> }
// Kayıt makineyi söylüyorsa o; yalnız istasyonu söylüyorsa istasyonun tek makinesi, birden çoksa makine bilinmez.
export function kaydinYeri(y: PanoYerleri, istasyonKodu: unknown, makineKodu: unknown): { istasyonId: number | null; makineId: number | null } {
  const m = typeof makineKodu === 'string' ? y.makineler.get(makineKodu) : undefined;
  if (m !== undefined) return { istasyonId: m.istasyonId, makineId: m.id };
  const istasyonId = (typeof istasyonKodu === 'string' ? y.istasyonlar.get(istasyonKodu) : undefined) ?? null;
  const tek = istasyonId === null ? [] : y.istasyonMakineleri.get(istasyonId) ?? [];
  return { istasyonId, makineId: tek.length === 1 ? tek[0]! : null };
}

/* ---------------- İşin ve makinenin durumu ---------------- */
// Hazırlıkta duran iş (5344) başlamamıştır ama makinesini tutar: panoda nedeniyle durmuş görünür, "bekliyor" yazılmaz. Neden, kartta "Durdu"nun yanındadır.
export const panoIsHali = (a: Pick<TakipAdimOkumasi, 'durum' | 'calisma' | 'bekleme' | 'hazirlikDurusu'>): Pick<PanoIsi, 'durum' | 'bekleme' | 'hazirlikDurdu'> => (a.hazirlikDurusu === null
  ? { durum: adimDurumu(a.durum, a.calisma), bekleme: a.bekleme } : { durum: 'durdu', bekleme: a.bekleme ?? `Hazırlıkta: ${a.hazirlikDurusu.neden}`, hazirlikDurdu: true });
export interface DurumGirdisi {
  // Şu an süren iş ve bu makinede başladığı an.
  acikIs: { isEmriId: number; baslama: string | null } | null;
  isler: readonly Pick<PanoIsi, 'isEmriId' | 'durum' | 'bekleme'>[];
  planliNeden: (isEmriId: number) => boolean;
  // Duran iş hazırlıkta durduysa duruşun başladığı an; makinede bu iş hiç sürmediği için son bitiş onu söylemez.
  hazirlikDurusBasi: (isEmriId: number) => string | null;
  // En son işin bitişi; iş sürerken ya da hiç iş görmemişse null.
  sonBitis: string | null;
  planliDurus: MakineBolumu['durumlar'][number]['planliDurus'];
  // Elle girilen hâl ya da açık arıza kaydı; beri: başladığı an.
  ariza: { beri: string | null } | null;
  bakim: { beri: string | null } | null;
  tezgahCalisiyor: boolean;
  vardiyaDisi: boolean;
  simdi: number;
}
export interface DurumSonucu { durum: PanoMakineDurumu; isEmriId: number | null; neden: string | null; beri: string | null }
// Tek hâl kuralı, yukarıdan ilk uyan: Tablo, Canlı ve ayrıntı aynı cevabı okur. Makinesiz istasyon da bununla hesaplanır. Planlı bakımdaki
// makine arızalı gibi görünmesin diye planlı duruş elle bakımdan öncedir; mola saatinde süren iş çalışıyordur.
export function makineDurumu(g: DurumGirdisi): DurumSonucu {
  const duran = g.isler.find((i) => i.durum === 'durdu') ?? g.isler.find((i) => i.durum === 'durakli');
  const isEmriId = g.acikIs?.isEmriId ?? duran?.isEmriId ?? null;
  // Hazırlık durduktan sonra makinede başka iş çalıştıysa makine onun bitişinden beri duruyordur.
  const hazirlikBasi = duran === undefined ? null : g.hazirlikDurusBasi(duran.isEmriId);
  const durusBasi = hazirlikBasi === null || (g.sonBitis !== null && Date.parse(g.sonBitis) > Date.parse(hazirlikBasi)) ? g.sonBitis : hazirlikBasi;
  // Arızanın içeriği verilmez: bakım bölümünü görmeyen rol de makinenin arızalı olduğunu görür, kaydı görmez.
  if (g.ariza !== null) return { durum: 'ariza', isEmriId, neden: null, beri: g.ariza.beri };
  if (g.acikIs !== null) return { durum: 'calisiyor', isEmriId, neden: null, beri: g.acikIs.baslama };
  if (g.planliDurus !== null && Date.parse(g.planliDurus.baslangic) <= g.simdi) return { durum: 'planli-durus', isEmriId, neden: g.planliDurus.baslik, beri: g.planliDurus.baslangic };
  if (duran?.durum === 'durdu' && g.planliNeden(duran.isEmriId)) return { durum: 'planli-durus', isEmriId, neden: duran.bekleme, beri: durusBasi };
  if (g.bakim !== null) return { durum: 'bakim', isEmriId, neden: null, beri: g.bakim.beri };
  if (duran !== undefined) return { durum: duran.durum === 'durdu' ? 'durdu' : 'durakli', isEmriId, neden: duran.bekleme, beri: durusBasi };
  if (g.tezgahCalisiyor) return { durum: 'kayitsiz', isEmriId: null, neden: null, beri: null };
  if (g.vardiyaDisi) return { durum: 'vardiya-disi', isEmriId: null, neden: null, beri: null };
  return { durum: 'is-yok', isEmriId: null, neden: null, beri: g.sonBitis };
}

// Makinenin elle girilen hâli kayıttan önce gelir; arıza kaydı açık makine, hâli değiştirilmemişse de arızalıdır.
export const makineninKapanisi = (girilen: { durum: string; degisme: string } | undefined, kayit: { acilis: string | null } | undefined): Pick<DurumGirdisi, 'ariza' | 'bakim'> => ({
  ariza: girilen?.durum === 'ariza' ? { beri: girilen.degisme } : kayit === undefined ? null : { beri: kayit.acilis },
  bakim: girilen?.durum === 'bakim' ? { beri: girilen.degisme } : null,
});

// "GGGG-AA-GG SS:DD" tesis duvar saatinden an. Süren ya da bir gün içinde başlayacak ilk duruş.
const duvarAni = (d: string): number => {
  const [gun = '', saat = ''] = d.split(' ');
  const [s = 0, dk = 0] = saat.split(':').map(Number);
  return tesisGunBasi(gun) + (s * 60 + dk) * 60_000;
};
export const durusAraligi = (d: { bas: string; bit: string }): { bas: number; bit: number } => ({ bas: duvarAni(d.bas), bit: duvarAni(d.bit) });
export function siradakiPlanliDurus(duruslar: readonly { baslik: string; bas: string; bit: string }[], simdi: number): { baslik: string; baslangic: string; bitis: string } | null {
  const ilk = duruslar.map((d) => ({ baslik: d.baslik, ...durusAraligi(d) }))
    .filter((d) => d.bit > simdi && d.bas <= simdi + 86_400_000).sort((a, b) => a.bas - b.bas)[0];
  return ilk === undefined ? null : { baslik: ilk.baslik, baslangic: new Date(ilk.bas).toISOString(), bitis: new Date(ilk.bit).toISOString() };
}

/* ---------------- Plansız duruş süresi ---------------- */
interface MsAraligi { bas: number; bit: number }
// İstasyonun bugünkü plansız duruşu, yalnız vardiyası içinde: gece açık kalan duruş vardiya dışı saatleri saymaz. Aynı anda duran iki iş bir kez
// sayılır. Vardiyası bilinmeyen (null) istasyonun süresi uydurulmaz.
export function plansizDurusTopla(duruslar: readonly (MsAraligi & { istasyonId: number })[], calisma: ReadonlyMap<number, readonly MsAraligi[] | null>): MakineBolumu['plansizDuruslar'] {
  return [...new Set(duruslar.map((d) => d.istasyonId))].flatMap((istasyonId) => {
    const aralik = calisma.get(istasyonId) ?? null;
    if (aralik === null) return [];
    const dakika = Math.round(araliklariBirlestir(duruslar.filter((d) => d.istasyonId === istasyonId)).reduce((t, d) => t + kesisimDakika(aralik, d.bas, d.bit), 0));
    return dakika > 0 ? [{ istasyonId, dakika }] : [];
  });
}

/* ---------------- Çağrılar ---------------- */
// Çağrı kayıtları çağrı başına toplanır (eski Pano'nun kuralı): açılışı görülmeyen, kapanan, iptal edilen ya da 12 saati geçen çağrı açık değildir.
export const CAGRI_OMRU_MS = 12 * 3_600_000;
export interface CagriKaydi { callId?: unknown; team?: unknown; machine?: unknown; mc?: unknown; phase?: unknown; at: number; note?: unknown; userName?: unknown }
const metin = (d: unknown): string | null => (typeof d === 'string' && d.trim() !== '' ? d : null);
export function acikCagrilar(kayitlar: readonly CagriKaydi[], yerler: PanoYerleri, simdi: number): MakineBolumu['cagrilar'] {
  const grup = new Map<string, CagriKaydi[]>();
  for (const k of kayitlar) if (typeof k.callId === 'string') grup.set(k.callId, [...(grup.get(k.callId) ?? []), k]);
  return [...grup].flatMap(([id, l]) => {
    const asama = (p: string): CagriKaydi | undefined => l.find((k) => k.phase === p);
    const acilis = asama('open');
    if (acilis === undefined || asama('done') !== undefined || asama('cancel') !== undefined || simdi - acilis.at >= CAGRI_OMRU_MS) return [];
    return [{
      id, ekip: metin(acilis.team) ?? '', ...kaydinYeri(yerler, acilis.machine, acilis.mc), acilis: new Date(acilis.at).toISOString(),
      ustlenildi: asama('ack') !== undefined, yukseltildi: asama('esc') !== undefined, acan: metin(acilis.userName), ustlenen: metin(asama('ack')?.userName), not: metin(acilis.note),
    }];
  }).sort((a, b) => a.acilis.localeCompare(b.acilis));
}

/* ---------------- Bakım ---------------- */
const GUN = 86_400_000;
const YAKLASMA_GUNU = 7;
const sayi = (d: unknown): number | null => (typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : null);
const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());
// Arıza kapanana kadar açıktır. Periyodik planın vadesi son yapılış + aralıktır; hiç yapılmamış plan gecikmiştir, tarihi yoktur.
export function bakimBolumuKur(belgeler: readonly { kimlik: string; govde: unknown }[], yerler: PanoYerleri, simdi: number): BakimBolumu {
  const arizalar: BakimBolumu['arizalar'] = [];
  const planlar: BakimBolumu['planlar'] = [];
  for (const { kimlik, govde } of belgeler) {
    if (govde === null || typeof govde !== 'object') continue;
    const g = govde as Record<string, unknown>;
    if (g['type'] === 'ariza' && g['status'] !== 'done') {
      arizalar.push({ id: kimlik, ...kaydinYeri(yerler, g['st'], g['mc']), baslik: metin(g['title']) ?? '', acilis: iso(sayi(g['openedAt'])), acan: metin(g['openedBy']), ustlenen: metin(g['ackBy']) });
    } else if (g['type'] === 'plan' && g['active'] !== false) {
      const son = sayi(g['lastAt']);
      const sonraki = son === null ? null : son + (sayi(g['everyDays']) ?? 30) * GUN;
      const kalanGun = sonraki === null ? null : Math.round((sonraki - simdi) / GUN);
      planlar.push({
        id: kimlik, makineId: kaydinYeri(yerler, g['st'], g['mc']).makineId, baslik: metin(g['title']) ?? '', sonraki: iso(sonraki), kalanGun,
        durum: sonraki === null || sonraki < simdi ? 'gecikti' : sonraki <= simdi + YAKLASMA_GUNU * GUN ? 'yaklasti' : 'var',
      });
    }
  }
  return {
    arizalar: arizalar.sort((a, b) => (a.acilis ?? '').localeCompare(b.acilis ?? '')),
    planlar: planlar.sort((a, b) => (a.sonraki ?? '').localeCompare(b.sonraki ?? '')),
  };
}

/* ---------------- Sapma ---------------- */
// Dakikayla ölçülen eksik iş; öteki türlerin birimi başkadır, dakika gibi yazılmaz.
const DAKIKALI_EKSIK: ReadonlySet<string> = new Set(['plan-gerisi']);
export function sapmaBolumuKur(olaylar: SapmaBolumu['olaylar'], eksikIsler: SapmaBolumu['eksikIsler']): SapmaBolumu {
  const acikOlay = olaylar.filter((o) => o.kapanis === null);
  const acikEksik = eksikIsler.filter((o) => o.kapanis === null);
  const isler = new Map<number, SapmaBolumu['isler'][number]>();
  const ekle = (isEmriId: number | null, tur: SapmaBolumu['isler'][number]['tur'], dakika: number | null): void => {
    if (isEmriId === null) return;
    const o = isler.get(isEmriId);
    isler.set(isEmriId, o === undefined ? { isEmriId, tur, dakika, olay: 1 } : { ...((dakika ?? -1) > (o.dakika ?? -1) ? { isEmriId, tur, dakika } : o), olay: o.olay + 1 });
  };
  for (const o of acikOlay) ekle(o.isEmriId, o.tur, o.dakika);
  for (const o of acikEksik) ekle(o.isEmriId, o.tur, DAKIKALI_EKSIK.has(o.tur) ? o.deger : null);
  return { isler: [...isler.values()].sort((a, b) => a.isEmriId - b.isEmriId), olaylar: acikOlay, eksikIsler: acikEksik };
}

/* ---------------- Hazırlık ---------------- */
type IsHazirligi = HazirlikBolumu['isler'][number];
export type MaddeHali = 'tamam' | 'eksik' | 'muaf' | 'bilinmiyor' | 'gerekmez';
// Durdurmayan maddenin eksiği uyarıdır; durdurup durdurmadığını Ayarlar'daki etki söyler (Hazırlık listesi ve terminalle aynı). Gerekli: gerekmeyen ve muaf tutulan dışındakiler.
export function hazirlikSay(haller: Iterable<readonly [HazirlikMaddesi, { hal: MaddeHali; etki: TerminalEtkisi }]>): Pick<IsHazirligi, 'maddeler' | 'eksik' | 'uyari' | 'tamam' | 'gerekli'> {
  const maddeler = [...haller].map(([madde, { hal, etki }]) => ({ madde, hal: hal === 'eksik' && etki !== 'durdur' ? 'uyari' as const : hal }));
  const say = (h: string): number => maddeler.filter((m) => m.hal === h).length;
  return { maddeler, eksik: say('eksik'), uyari: say('uyari'), tamam: say('tamam'), gerekli: maddeler.length - say('gerekmez') - say('muaf') };
}

/* ---------------- Sıra, dikkat, özet ---------------- */
// Bölünmüş işin paketi terminalin açtığı paylarınkidir (`acilanPaketler`): hepsi bitmişse biter, hepsi gönderilmişse terminaldedir;
// gönderilmemiş tek pay işi taslak bırakır.
type PaketDurumu = IsHazirligi['paket'];
interface PaketKaydi { durum: string | null }
export function isPaketDurumu(butun: PaketKaydi | null, paylar: ReadonlyMap<number, PaketKaydi>, canliPayNolari: readonly number[]): PaketDurumu {
  const oku = (p: PaketKaydi | null): PaketDurumu => PAKET_DURUMLARI.find((d) => d === p?.durum) ?? null;
  const acilan = acilanPaketler(butun, paylar, canliPayNolari).map(oku);
  if (acilan.every((d) => d === null)) return oku(butun);
  if (acilan.every((d) => d === acilan[0])) return acilan[0]!;
  return acilan.every((d) => d === 'published' || d === 'done') ? 'published' : 'draft';
}

// 5560: son gönderimin anı ve kişisi. Geri çekilen pakette alanlar durur ama iş terminalde değildir: yalnız gönderilmiş durumda okunur. Geçmişin
// son satırı bu sürümün değilse kişi bilinmez. Sunucu damgası olmayan eski gönderimde paketin kendi yayın anı okunur.
interface GonderimKaydi extends PaketKaydi { surum: unknown; yayinAni: unknown; sonGonderim: unknown }
type GonderimOzeti = NonNullable<IsHazirligi['gonderim']>;
const gecerliAn = (d: unknown): number | null => (typeof d === 'number' && Number.isFinite(d) && Math.abs(d) <= 8.64e15 ? d : null);
function sonGonderimi(p: GonderimKaydi): { an: number | null; kisi: string | null } {
  const satir = p.sonGonderim !== null && typeof p.sonGonderim === 'object' ? p.sonGonderim as Record<string, unknown> : {};
  const buSurum = typeof p.surum === 'number' && satir['v'] === p.surum;
  const kisi = buSurum && typeof satir['by'] === 'string' ? satir['by'].trim() : '';
  return { an: (buSurum ? gecerliAn(satir['gonderimAt']) : null) ?? gecerliAn(p.yayinAni), kisi: kisi === '' ? null : kisi };
}
const gonderildiMi = (p: PaketKaydi | null): boolean => p?.durum === 'published' || p?.durum === 'done';
export function gonderimOzeti(butun: GonderimKaydi | null, paylar: ReadonlyMap<number, GonderimKaydi>, canliPayNolari: readonly number[], yayiniOnayli: boolean): GonderimOzeti {
  const acilan = acilanPaketler(butun, paylar, canliPayNolari);
  const giden = acilan.filter((p) => p !== null && gonderildiMi(p));
  const son = giden.length < acilan.length ? null : giden.map((p) => sonGonderimi(p!)).reduce((a, b) => ((b.an ?? -Infinity) > (a.an ?? -Infinity) ? b : a));
  return {
    giden: giden.length, toplam: acilan.length, an: son === null || son.an === null ? null : new Date(son.an).toISOString(), kisi: son?.kisi ?? null,
    gonderilmedenAcik: acilan.some((p) => !gonderildiMi(p) && terminaldeMi([p], yayiniOnayli)),
  };
}

export interface SiralananIs { isEmriId: number; durum: PanoIsi['durum']; baslar: string | null; termin: string | null; emirNo: string; opNo: number }
const bosSonda = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);
// Sapma sırayı değiştirmez: sapmayı göremeyen kişi sıradan da anlayamaz.
export function isSirasi(kuyruk: ReadonlyMap<number, number>): (a: SiralananIs, b: SiralananIs) => number {
  const calisan = (i: SiralananIs): number => (i.durum === 'bekliyor' ? 1 : 0);
  const yer = (i: SiralananIs): number => kuyruk.get(i.isEmriId) ?? Number.MAX_SAFE_INTEGER;
  return (a, b) => calisan(a) - calisan(b) || yer(a) - yer(b) || bosSonda(a.baslar, b.baslar) || bosSonda(a.termin, b.termin)
    || a.emirNo.localeCompare(b.emirNo, 'tr') || a.opNo - b.opNo;
}

export function isDikkati(isEmriId: number, b: Pick<PanoBolumleri, 'sapma' | 'hazirlik'>): (typeof IS_DIKKATLERI)[number] | null {
  if (b.sapma?.isler.some((x) => x.isEmriId === isEmriId)) return 'sapma';
  const h = b.hazirlik?.isler.find((x) => x.isEmriId === isEmriId);
  if (h === undefined) return null;
  return h.eksik > 0 ? 'eksik' : h.uyari > 0 ? 'uyari' : h.ilkParca === 'bekliyor' ? 'ilk-parca' : null;
}
// Makinesiz istasyon: yalnız istasyona yazılmış kayıtlar.
export function istasyonDikkati(i: { id: number; isler: readonly number[] }, b: Pick<PanoBolumleri, 'makine' | 'sapma' | 'bakim'>): (typeof MAKINE_DIKKATLERI)[number] | null {
  const burada = (k: { istasyonId: number | null; makineId: number | null }): boolean => k.makineId === null && k.istasyonId === i.id;
  if (b.bakim?.arizalar.some(burada)) return 'ariza';
  if (b.sapma?.isler.some((x) => i.isler.includes(x.isEmriId))) return 'sapma';
  return b.makine?.cagrilar.some(burada) ? 'cagri' : null;
}
export function makineDikkati(m: { id: number; isler: readonly number[] }, b: Pick<PanoBolumleri, 'makine' | 'sapma' | 'bakim'>): (typeof MAKINE_DIKKATLERI)[number] | null {
  if (b.makine?.durumlar.some((d) => d.makineId === m.id && d.durum === 'ariza')) return 'ariza';
  if (b.sapma?.isler.some((x) => m.isler.includes(x.isEmriId))) return 'sapma';
  if (b.makine?.cagrilar.some((c) => c.makineId === m.id)) return 'cagri';
  return b.bakim?.planlar.some((p) => p.makineId === m.id && p.durum !== 'var') ? 'bakim' : null;
}
