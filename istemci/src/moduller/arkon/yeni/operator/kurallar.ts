import { gorunenHal, HAZIRLIK_DURDU, tmiBitti } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { operatordeGizli } from '../../../../../../arkon/web/src/data/bekleyen-emir.ts';
import { ILK_PARCA_KARAR_BEKLIYOR_ILETISI, KALITE_MERKEZI_RET_UYARISI, ilkParcaKarari, kararBekleyenEki, yenidenIlkParcaAcik } from '../../../../../../arkon/web/src/data/ilk-parca.ts';
import { kalanAdet } from '../../../../../../arkon/web/src/data/sayac-halkasi.ts';
import { TEKRAR_OLCUM } from '../../../../../../arkon/web/src/data/otomatik-numune.ts';
import { anlikPencereler } from '../../../../../../arkon/web/src/data/vardiya-gunu.ts';
import { KM_BAGSIZ_ILK_PARCA_UYARISI, KM_BAGSIZ_PLAN_UYARISI } from '../../../../../../arkon/web/src/data/numune.ts';
import { yuzdeMetni } from '../../../../../../arkon/web/src/data/yuzde.ts';
import type { MakineDurumu } from '../../../../ortak/arayuz/index.ts';
import type { OpType } from '../hazirlik/tipler.ts';
import { oeeHesapla, type DurumOlayi, type OeeOrtami, type OeeSonucu, type SayimKaydi } from '../cekirdek/oee.ts';
import type { AnlikVardiya } from '../cekirdek/vardiya.ts';
import type { TerminalOeeCevabi } from '#paylasilan/sozlesme/rapor.ts';
import { cevrimSuresiSn, uretimHedefi, type UretimHedefi } from '#paylasilan/uretim-hedefi.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { istasyonPaketleri, planOnce, sahaAtamasi, yedekSira, yedekSirayaGore } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { SIMGELER, type SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { degisiklikBeklemesi } from '../../../uretim-emirleri/disari.ts';
import { dakikaMetni, sayi, sure } from '../cekirdek/bicim.ts';
import type { IstasyonSatiri } from '../cekirdek/tesis.ts';
import { araNumuneSikligi, isKurallari, istasyonAyari, isTuru, numuneEtiketi, numuneOlculeri, numunePlani, siradakiOlcen } from '../hazirlik/index.tsx';
import type { SeritAraligi } from '../../../../../../arkon/web/src/data/numune-seridi.ts';
import type { Uyari } from '../hazirlik/tipler.ts';
import type { ScrapReason } from '../cekirdek/tipler.ts';
import type {
  DurumParcasi, Gorev, GorevEylemi, IlkParcaDurumu, Is, KaliteNumunesi, KontrolTakvimi, LotKarari, LotSinifi, Meas, Olcen, Pkg, PlanItem, Result, SiradakiKontrol, Ton,
  CagriIletisi, CagriIletisiHali,
} from './tipler.ts';

// Duruş ve hazırlık da biter: düğme neyi bitirdiğini adında söyler.
export const ISI_BITIR = 'İşi bitir';

// Operatör ekranının saf hesapları (operator.ts, operator-parcalar.ts, bilesenler.ts). Eski ekranda bileşenin içindeydi ya da modül
// değişkenini (vardiya, kurallar) okuyordu; burada girdi olarak verilir. Eskisiyle eşliği esitlik.test.ts gerçek modülle sınar.

// Eski renk değişkeni -> ton adı (veri modüllerinden gelen görev kartı eski biçimde renk taşır).
export function tonAdi(c: string | null | undefined): Ton {
  const m = /--(run|hold|stop|done|hazard|idle)\b/.exec(c ?? '');
  return (m?.[1] as Ton | undefined) ?? 'idle';
}
// Kayıttaki simge adı ortak sette yoksa yakın karşılığı; o da yoksa yedek.
const SIMGE_KARSILIGI: Readonly<Record<string, SimgeAdi>> = { thermo: 'thermometer', qr: 'scan', hex: 'cube', calendar: 'gantt' };
export function simgeSec(ad: string | null | undefined, yedek: SimgeAdi = 'alert'): SimgeAdi {
  if (ad && Object.hasOwn(SIMGELER, ad)) return ad as SimgeAdi;
  return (ad && SIMGE_KARSILIGI[ad]) || yedek;
}

// İstasyona atanmış iş yokken ekrandaki boş iş (istasyonlar.ts EMPTY_ORDER): hedefi yoktur, sayaç `sayacGosterimi` ile "—" gösterir.
export const bosIs = (ist: Pick<IstasyonSatiri, 'l'>): Is =>
  ({ no: '—', part: 'Bu istasyona atanmış iş yok', op: ist.l, state: 'queued', good: 0, scrap: 0, target: 0, cycle: 0, due: '—', baseGood: 0, meas: {}, pins: [], empty: true });

// 3719: iş değişince sekme varsayılana döner; ama istasyonun "iş yok" yer tutucusundan ilk gerçek işe geçişte kullanıcının seçtiği sekme bozulmaz
// (iş yüklenirken tıklanan sekme sonradan sıfırlanıyordu). 'baslangic' ilk yerleşim, 'sifirla' gerçek iş değişimi, 'koru' yer tutucudan ilk işe geçiş.
export type SekmeKarari = 'baslangic' | 'sifirla' | 'koru';
export const sekmeKarari = (onceki: { bos: boolean } | null): SekmeKarari => (onceki === null ? 'baslangic' : onceki.bos ? 'koru' : 'sifirla');

export const geriAlmaAni = (r: Result): number | null => (typeof r['geriAlma'] === 'number' ? r['geriAlma'] : null);
export const sonucAlanlari = (r: Result) => ({
  state: r.state || 'queued', good: r.good || 0, scrap: r.scrap || 0, meas: r.meas || {}, olcuIzleri: r.olcuIzleri || {}, pins: r.pins || [], baseGood: r.baseGood ?? 0,
  acks: r.acks || {}, toolsAt: r.toolsAt || {}, sr: r.sr || {}, kart: (r['kart'] as number | null | undefined) ?? null,
  geriAlma: geriAlmaAni(r),
});

// 3894: sunucunun saydığı sağlam (karar bekleyen dahil, `tmi.saglam`). Yerel sonuç gecikmeli yazılır ve yalnız bu cihazdadır; açılışta
// sayaç bundan aşağıda kalmaz. Alan yoksa null: yalnız yerel sonuç geçerlidir.
export function sunucuSaglami(p: Pkg | null | undefined): number | null {
  const tmi = p ? (p as { tmi?: unknown }).tmi : undefined;
  const n = tmi && typeof tmi === 'object' ? (tmi as { saglam?: unknown }).saglam : undefined;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
const acilisIyisi = (yerel: number | undefined, p: Pkg | null | undefined): number => Math.max(yerel || 0, sunucuSaglami(p) ?? 0);

// 4754: bu cihazda gönderilmeyi bekleyen sayımlar. Sonuç belgesi gecikmeli yazılır; sayfa erken yenilenince basılan adet belgede yoktur ama
// kayıt kuyruktadır ve CORE'a gidecektir: ekran onu göstermezse operatör ikinci kez girer. Karar bekleyenin adedi ekrandan zaten düşmüştür.
export interface BekleyenSayim { pkgId: string; tur: 'good' | 'scrap'; fark: number; at: number; onceki?: number }
export const gitmemisSayimVar = (kuyruk: Parameters<typeof bekleyenSayimlar>[0], pkgId: string | null): boolean => bekleyenSayimlar(kuyruk).some((b) => b.pkgId === pkgId);
export const bekleyenSayimlar = (kuyruk: readonly { tur: string; satir: Record<string, unknown>; durum: string; onceki?: number }[]): BekleyenSayim[] =>
  kuyruk.flatMap(({ tur, satir: x, durum, onceki }) => (tur === 'counts' && (durum === 'bekliyor' || durum === 'gonderiliyor') && typeof x['pkgId'] === 'string'
    && (x['kind'] === 'good' || x['kind'] === 'scrap') && Number.isSafeInteger(x['delta']) && typeof x['at'] === 'number'
    ? [{ pkgId: x['pkgId'], tur: x['kind'], fark: x['delta'] as number, at: x['at'], ...(onceki === undefined ? {} : { onceki }) }] : []));

// Belgeden sonra basılan bekleyen adet belgeye eklenir, CORE'un sayısına eklenmez: sunucu kaydı yazmış ama cevabı kaybolmuş olabilir, toplansa
// aynı parça iki kez görünürdü. Azaltmada büyük olandan düşülür: CORE henüz azalmadıysa sayı yukarıda kalmasın.
export function acilisSayisi(belge: number, core: number, bekleyen: number): number {
  return bekleyen > 0 ? Math.max(belge + bekleyen, core) : Math.max(0, Math.max(belge, core) + bekleyen);
}
function acilisSayilari(x: { good?: number; scrap?: number }, belgeAni: number | null, p: Pkg, bekleyen: readonly BekleyenSayim[]): { good: number; scrap: number } {
  // İlk bekleyen basılırken ekrandaki sayı biliniyorsa belgenin yerine geçer: belge ondan geride kalmış olabilir (CORE öndeyken bekleyen
  // adet CORE'un içindeymiş gibi görünürdü).
  const say = (tur: BekleyenSayim['tur'], belge: number, core: number) => {
    const b = bekleyen.filter((y) => y.pkgId === p.id && y.tur === tur && (belgeAni === null || y.at > belgeAni));
    return acilisSayisi(b[0]?.onceki ?? belge, core, b.reduce((t, y) => t + y.fark, 0));
  };
  return { good: say('good', x.good || 0, sunucuSaglami(p) ?? 0), scrap: say('scrap', x.scrap || 0, 0) };
}

// Kuyruk boşalınca CORE'dan yeniden okunacak iş: yalnız sayısını CORE'un tuttuğu. CORE'un tutmadığı sayı ve hurda sonuç belgesinde eskidir;
// okunsa bekleyenden eklenen adet ekrandan silinirdi.
export function kuyrukSonrasiOkunur(p: Pkg, bekleyen: readonly BekleyenSayim[]): boolean {
  const b = bekleyen.filter((x) => x.pkgId === p.id);
  return b.length > 0 && b.every((x) => x.tur === 'good') && sunucuSaglami(p) !== null;
}

// İşin açılışta görüneceği hâl: CORE'un bildirdiği (`tmi.hal`). Sonuç belgesi durum değişince gecikmeli yazılır, tarayıcı erken kapanırsa eski
// kalır. Belgedeki hâl geçerliyse null: CORE hâl bildirmiyorsa, işin bu cihazdan gitmemiş kaydı varsa, iş terminalde bitmişse, hazırlıktaysa
// (CORE'da ayrı bir hâl değildir) ya da kişi ara vermişken iş başkalarıyla sürüyorsa (CORE'da çalışıyor, belgede duraklamış).
// CORE'un bildirdiği süren hazırlık duruşu (`tmi.hazirlikDurusu`).
const hazirlikDurusuOku = (p: Pkg | null | undefined): { neden?: unknown } | null => (p as { tmi?: { hazirlikDurusu?: { neden?: unknown } | null } | null } | null | undefined)?.tmi?.hazirlikDurusu ?? null;
const hazirlikDurusu = (p: Pkg | null | undefined): boolean => hazirlikDurusuOku(p) !== null;
// Duran hazırlığın neden kodu. CORE'un bildirdiği geçerlidir (iki cihaz durdurduysa ilk neden kalır); hazırlığa bu ekranda dönülüp yeniden
// durdurulduysa paketteki eskidir ve ekrandaki alınır.
export function hazirlikDurusNedeni(dilimler: readonly DurumParcasi[], anahtar: string, p: Pkg | null | undefined): string | null {
  const isin = dilimler.filter((x) => x.is === anahtar), son = isin[isin.length - 1];
  const ekrandaki = son?.s === 'stopped' ? son.n ?? null : null, core = hazirlikDurusuOku(p)?.neden;
  return ekrandaki !== null && isin.some((x) => x.hazirligaDonus) ? ekrandaki : typeof core === 'string' ? core : ekrandaki;
}
// Başka cihazın durdurduğu hazırlık burada da durmuş görünür; iş hazırlıktan çıktıysa kendiliğinden düşer.
export const hazirlikDurduMu = (state: string, p: Pkg | null | undefined): boolean => state === 'setup' && hazirlikDurusu(p);
const ACIK_HALLER: readonly unknown[] = ['queued', 'running', 'paused', 'stopped'];
export function coreHali(r: Pick<Result, 'state'> | null | undefined, p: Pkg | null | undefined, gitmemis = false): Is['state'] | null {
  const hal = (p as { tmi?: { hal?: unknown } | null } | null | undefined)?.tmi?.hal;
  const belgedeki = r?.state || 'queued';
  if (hazirlikDurusu(p) && !gitmemis && belgedeki !== 'done') return belgedeki === 'setup' ? null : 'setup';
  if (!ACIK_HALLER.includes(hal) || gitmemis || belgedeki === 'done' || belgedeki === 'setup' || hal === belgedeki || (hal === 'running' && belgedeki === 'paused')) return null;
  return hal as Is['state'];
}

// Gönderilmeyi bekleyen son durum kaydı, iş başına: sonuç belgesinden yeniyse iş o hâlle açılır. Kayıtsız cihazda belge sayfayla birlikte
// silinir, kayıt kalır (4754); eski hâl görünürse operatör aynı düğmeye ikinci kez basar.
export interface BekleyenHal { hal: Is['state']; at: number; hazirlikDurdu?: boolean }
const KAYITLI_HALLER: readonly unknown[] = ['running', 'paused', 'stopped', 'setup', 'done'];
export const bekleyenHaller = (kuyruk: Parameters<typeof bekleyenSayimlar>[0]): Map<string, BekleyenHal> =>
  new Map(kuyruk.flatMap(({ tur, satir: x, durum }): [string, BekleyenHal][] => (tur === 'events' && (durum === 'bekliyor' || durum === 'gonderiliyor')
    && typeof x['pkgId'] === 'string' && KAYITLI_HALLER.includes(x['state']) && typeof x['at'] === 'number' ? [[x['pkgId'], x['state'] === 'stopped' && x['hazirlik'] === true ? { hal: 'setup', at: x['at'], hazirlikDurdu: true } : { hal: x['state'] as Is['state'], at: x['at'] }]] : [])));

// İstasyonun paketleri ekrandaki işlerle birleşir (operator.ts mergePkgs). Önizlemede yalnız önizlenen paket görünür, sonuç okunmaz.
// 4059 a: biten iş vardiya bitene kadar listede görünür, vardiya değişince listeden kalkar; kayıt silinmez. Bitiş anı işin sonucunun son
// yazımıdır (bitirince yazılır). Sonucu olmayan biten iş (emir CORE'da kapandı, bu istasyonda sayılmadı) bu vardiyaya ait sayılmaz.
export function oncekiVardiyadaBitti(x: Pick<Is, 'state'>, sonuc: Pick<Result, 'at'> | undefined, vardiyaBasi: number): boolean {
  if (x.state !== 'done') return false;
  return !(sonuc && typeof sonuc.at === 'number' && sonuc.at >= vardiyaBasi);
}

// Sunucu biten adımın paketini artık vermez; ekrandaki biten iş yine de vardiya sonuna ya da operatör başka işe geçene kadar kalır (4059 a).
// Kalmazsa ekran kendiliğinden kuyruğun başına, önceki adımı bitmemiş bir operasyona geçer. Sonucu henüz yazılmamış iş yeni bitmiştir.
export function ekrandakiBiteniTut(liste: readonly Is[], ekrandaki: Is | undefined, sonuclar: Readonly<Record<string, Result>>, vardiyaBasi: number | null): Is[] {
  const id = ekrandaki?.state === 'done' ? ekrandaki.pkg?.id : undefined;
  if (ekrandaki === undefined || id === undefined || liste.some((x) => x.pkg?.id === id)) return [...liste];
  const r = sonuclar[id];
  return r !== undefined && vardiyaBasi !== null && oncekiVardiyadaBitti(ekrandaki, r, vardiyaBasi) ? [...liste] : [ekrandaki, ...liste];
}

// CORE bitirmeyi reddetmişken sonuç belgesi "bitti" yazılmış iş kilitli kalıyordu; sunucu böyle işin CORE'daki hâlini `tmi.bitisYazilmadi`
// ile söyler, iş o hâlle açılır.
export function gercekSonuc(r: Result | undefined, p: Pick<Pkg, 'tmi'>): Result | undefined {
  const hal = (p.tmi as { bitisYazilmadi?: unknown } | null | undefined)?.bitisYazilmadi;
  return r?.state === 'done' && typeof hal === 'string' ? { ...r, state: hal as Result['state'] } : r;
}

export function paketleriBirlestir(
  liste: readonly Is[], paketler: readonly Pkg[], sonuclar: Readonly<Record<string, Result>> | null, istasyon: string, onizleme: string | null,
  vardiyaBasi: number | null = null, gitmemis: ReadonlySet<string> = new Set(),
  bekleyen: readonly BekleyenSayim[] = [], haller: ReadonlyMap<string, BekleyenHal> = new Map(),
): Is[] {
  const benim = onizleme ? paketler.filter((p) => p.id === onizleme) : istasyonPaketleri(paketler, istasyon);
  let cikti: Is[] = liste.filter((x) => !x.pkg || benim.some((p) => p.id === x.pkg?.id));
  for (const p of [...benim].sort((a, b) => (a.publishedAt || 0) - (b.publishedAt || 0))) {
    const i = cikti.findIndex((x) => (x.pkg && x.pkg.id === p.id) || (!x.pkg && x.no === p.no));
    const taban = { no: p.no, part: p.part, op: p.op, due: p.due || '—', urgent: p.priority === 'urgent', target: p.target, cycle: p.cycle, pkg: p };
    const r = !onizleme && sonuclar ? gercekSonuc(sonuclar[p.id], p) : undefined;
    const belgeAni = typeof r?.at === 'number' ? r.at : null;
    const b = haller.get(p.id);
    const bekleyenHal = !onizleme && b && (belgeAni === null || b.at > belgeAni) ? b : null;
    const hal = onizleme ? null : bekleyenHal !== null ? bekleyenHal.hal : coreHali(r, p, gitmemis.has(p.id));
    // Gitmemiş kayıt sunucunun bildiğinden yenidir: duruş da ondan okunur.
    const durus = (state: Is['state']) => (onizleme ? null : { hazirlikDurdu: gitmemis.has(p.id) ? state === 'setup' && bekleyenHal?.hazirlikDurdu === true : hazirlikDurduMu(state, p) });
    const acilis = (x: { good?: number; scrap?: number }) => acilisSayilari(x, belgeAni, p, bekleyen);
    if (i >= 0) {
      const once = cikti[i]!;
      cikti[i] = {
        ...once, ...taban,
        fresh: onizleme ? false : once.pkg ? (once.pkg.version !== p.version || !!once.fresh) : true,
        baseGood: once.pkg ? once.baseGood : once.good,
        ...(r && !once.pkg ? { ...sonucAlanlari(r), state: r.state || once.state, ...acilis(r) } : null),
        ...(!r && !once.pkg && !onizleme ? acilis(once) : null),
        ...(hal !== null && !once.pkg ? { state: hal } : null),
        ...(once.pkg ? null : durus(hal ?? r?.state ?? once.state)),
        ...(r && once.pkg ? { pins: r.pins || once.pins || [] } : null),
        // 4695: bitiş CORE'da geri alınmışsa bu ekranda biten iş de açılır. Yalnız görülmemiş geri alma açar: Bitir'den hemen sonra okunan
        // eski "duraklı" belge işi geri açmasın.
        ...(r && once.pkg && geriAlmaAni(r) !== null && geriAlmaAni(r) !== (once.geriAlma ?? null)
          ? { geriAlma: geriAlmaAni(r), ...(once.state === 'done' && r.state === 'paused' ? { state: 'paused' } : null) } : null),
      } as Is;
    } else {
      const yeni = { state: 'queued', good: 0, scrap: 0, meas: {}, pins: [], fresh: !r && !onizleme, baseGood: 0, ...(r ? sonucAlanlari(r) : null), ...(hal === null ? null : { state: hal }), ...taban } as Is;
      cikti = [onizleme ? yeni : { ...yeni, ...durus(yeni.state), ...acilis(yeni) }, ...cikti];
    }
  }
  // TMI'de biten emrin işi terminalde de biter (kart #1194): sayaç kapanır, iş biten işlere geçer. 4695: geri alma işareti görülmemiş
  // sayılır; emir yeniden açılmış ama paket eski okunmuşsa sonraki yenileme işi açar.
  cikti = cikti.map((x) => (tmiBitti(x.pkg as { tmi?: { bitti?: unknown } } | undefined) && x.state !== 'done' ? { ...x, state: 'done', geriAlma: null } : x));
  // 3131: bekletilen emrin başlamamış işi listede görünmez; emir devam edince paket yine gelir (önizleme gösterir).
  if (!onizleme) cikti = cikti.filter((x) => !operatordeGizli(x));
  if (!onizleme && vardiyaBasi !== null) cikti = cikti.filter((x) => !oncekiVardiyadaBitti(x, x.pkg ? sonuclar?.[x.pkg.id] : undefined, vardiyaBasi));
  // Sıra: Hazırlık kuyruğu ve canlı plan (planOnce), sonra Planlama'daki sıra (pkg.seq), sonra emir ve operasyon numarası (yedekSira).
  return cikti.map((x, i) => ({ x, k: yedekSira(x.pkg, i) }))
    .sort((a, b) => planOnce(a.x.pkg, b.x.pkg) || yedekSirayaGore(a.k, b.k)).map((x) => x.x);
}

// 4693 D2: emirde seçili makineler (birincil ve adaylar). null: emirde makine seçili değil, işi saha ataması yönetiyor ya da iş bölünmüş;
// bu durumlarda "emirde seçili değil" denmez.
export function emirdeSeciliMakineler(
  pkg: (Parameters<typeof sahaAtamasi>[0] & { mc?: string; tmi?: { isEmriId?: unknown; adayMakineleri?: unknown; parca?: unknown } }) | null | undefined,
): string[] | null {
  if (!pkg?.mc || typeof pkg.tmi?.isEmriId !== 'number' || pkg.tmi.parca != null || sahaAtamasi(pkg)) return null;
  const adaylar = pkg.tmi.adayMakineleri;
  return [...new Set([pkg.mc, ...(Array.isArray(adaylar) ? adaylar.filter((x): x is string => typeof x === 'string') : [])])];
}

// 5439: biten ya da süren operasyona sonradan gelen parça (hatalı ayrılıp kabul edilen ya da tekrar işlenen). İş kendi numarasıyla kaydedilir;
// çalışan onu ana emrin devamı olarak okur. onceki: bu operasyonda daha önce bitenler. null: iş gelen parçanın değil.
export interface DevamBilgisi { anaEmirNo: string; onceki: number }
export function devamBilgisi(pkg: { tmi?: object | null } | null | undefined): DevamBilgisi | null {
  const d = (pkg?.tmi as { devam?: Partial<DevamBilgisi> | null } | null | undefined)?.devam;
  return typeof d?.anaEmirNo === 'string' && typeof d.onceki === 'number' ? { anaEmirNo: d.anaEmirNo, onceki: d.onceki } : null;
}
export const gelenParcaMetni = (adet: number): string => `${sayi(adet)} parça daha geldi`;
export const devamToplami = (d: DevamBilgisi, iyi: number): string => (iyi > 0 ? `Toplam ${sayi(d.onceki + iyi)} bitti` : `Önceden ${sayi(d.onceki)} bitti`);

// Başka istasyona yayınlanan paket bu terminalin listesini değiştirmez; atölyedeki her tablet aynı anda bütün paketleri yeniden
// çekmesin. Paket daha önce bu istasyonunsa (Hazırlık makinesini değiştirdi) ya da iletide makine yoksa liste yenilenir.
export function paketIletisiYenilemeIster(makine: unknown, kimlik: unknown, istasyon: string, bilinen: Readonly<Record<string, { machine?: string } | undefined>>): boolean {
  if (typeof makine !== 'string' || makine === istasyon) return true;
  return bilinen[String(kimlik)]?.machine === istasyon;
}

// 4214 D2a: sunucunun paket kaydı iletisi ($db, pkgs) Hazırlık'ın kuyruk sırasını ve saha atamasını taşır. Liste yalnız iletinin istasyonları
// (st) bu istasyonu içeriyorsa, paket şu an bu istasyondaysa ya da iletide istasyon yoksa (bilinmiyor) yeniden okunur.
export function kayitIletisiYenilemeIster(m: Readonly<Record<string, unknown>>, istasyon: string, bilinen: Readonly<Record<string, { machine?: string } | undefined>>): boolean {
  if (m['type'] !== '$db' || m['store'] !== 'pkgs') return false;
  const st = m['st'];
  if (!Array.isArray(st) || st.length === 0 || st.includes(istasyon)) return true;
  return bilinen[String(m['id'])]?.machine === istasyon;
}
// Ard arda gelen kayıt iletileri (kuyruk sırası her iş için bir ileti yayar) tek okumada birleşir.
export const KAYIT_ILETISI_BEKLEME_MS = 300;

// Kalıcı terminal gizliyken saatin aralığı: saniyelik çizim durur; saate bağlı uyarı (kontrol zamanı, uzak kip) en çok bu kadar gecikir.
export const GIZLI_SAAT_MS = 5000;

// Yenilemeden sonra ekrandaki işin yeni sırası. İş listeden düştüyse (emir bekletildi, paket geri çekildi) ekran sıradaki işe geçer:
// eski sıra kısalan listede ya yoktur ya başka işi gösterir, şerit "Önizleme" derken düğmeler başka işe yazardı (3131 Test D1).
export function etkinIsSirasi<T>(isler: readonly T[], anahtar: (x: T) => string, etkin: string | null, onceki: number): number {
  if (etkin === null) return onceki;
  const i = isler.findIndex((x) => anahtar(x) === etkin);
  return i >= 0 ? i : 0;
}

// Terminal açılınca ya da yenilenince ekrana gelecek iş: kuyruğun ilki değil, tezgâhtaki iş. Kullanıcı yenilemeden önceki işine döner:
// bu cihazın son işi çalışıyor, ayarda ya da duruştaysa o; yoksa istasyonun çalışan, sonra ayardaki ya da duruştaki işi; yoksa cihazın
// duraklatılmış son işi. Hiçbiri yoksa kuyruğun ilki. Çok makineli istasyonda tezgâhtaki iş yandaki operatörün olabilir: adet yanlış işe
// yazılmasın diye kendiliğinden açılmaz, sıradaki ilk iş gelir.
const TEZGAHTA: readonly string[] = ['running', 'setup', 'stopped'];
export function acilisIsSirasi<T extends { state: string }>(
  isler: readonly T[], anahtar: (x: T) => string, sonIs: string | null, cokMakineli = false,
): number {
  const son = sonIs === null ? -1 : isler.findIndex((x) => anahtar(x) === sonIs);
  const sonDurum = isler[son]?.state ?? '';
  if (TEZGAHTA.includes(sonDurum)) return son;
  const buradaki = (uygun: (durum: string) => boolean) => isler.findIndex((x) => uygun(x.state));
  const duraklatilan = sonDurum === 'paused' ? son : -1;
  const adaylar = cokMakineli ? [duraklatilan, buradaki((d) => d === 'queued')] : [buradaki((d) => d === 'running'), buradaki((d) => TEZGAHTA.includes(d)), duraklatilan];
  return adaylar.find((i) => i >= 0) ?? 0;
}

// Çok makineli istasyonda açılışta tezgâhta iş varken cihazın kendi işi yoksa kişinin buradaki işi açılır (en yeni giriş önce); o da yoksa
// 'liste': operatör işini listeden seçer.
export function acilistaKisininIsi(
  isler: readonly Pick<Is, 'pkg' | 'state'>[], islerim: readonly { emirId: number; isEmriId: number | null; istasyon: string; giris: string }[], istasyon: string,
): number | 'liste' | null {
  if (!isler.some((x) => TEZGAHTA.includes(x.state))) return null;
  for (const s of islerim.filter((x) => x.istasyon === istasyon).sort((a, b) => b.giris.localeCompare(a.giris))) {
    const i = isler.findIndex((x) => tmiEmirId(x.pkg) === s.emirId && (s.isEmriId === null || tmiIsEmriId(x.pkg) === s.isEmriId));
    if (i >= 0) return i;
  }
  return 'liste';
}

/* ── numune planı ve kontrol takvimi (operator-parcalar.ts) ── */

// İlk parça kapısının ölçüleri; kapının açık olup olmadığını ölçüm değil Kalite Merkezi kararı belirler (denetim #12).
export const ilkParcaKalemleri = (o: Pick<Is, 'pkg'>): PlanItem[] =>
  (o.pkg && isTuru(o.pkg) === 'cnc' ? numunePlani(o.pkg).filter((r) => r.when === 'first' && r.gate).flatMap((r) => numuneOlculeri(o.pkg!, r)) : []);
// 3717: bağsız planda numune isteği yazılır ama Kalite Merkezi'ne açılmaz; operatör uyarıyı görür. 3718 a: elle etiket yerine gönderim yolu.
export function bagsizNumuneBildirimi(olcuSayisi: number, gonderim: string, ilkParcaVar: boolean): string {
  return `Numune isteği gönderildi · ${String(olcuSayisi)} ölçü · ${gonderim} · ${KM_BAGSIZ_PLAN_UYARISI}${ilkParcaVar ? ' ' + KM_BAGSIZ_ILK_PARCA_UYARISI : ''}`;
}
// 3718 a: gönderim anının geçici bildirimi; kalıcı durum "Şimdi" kartındaki numune yolundadır.
export const numuneGonderildiBildirimi = (olcuSayisi: number, gonderim: string): string => `Numune kaliteye yola çıktı · ${String(olcuSayisi)} ölçü · ${gonderim}`;

// 3718 a: bekleyen numunenin yolu "Şimdi" kartında, aynı satırda: Yolda > Kalitede > Karar. Yalnız kalite istasyonuna giden numunede
// (teslim adımı olan); stok kutusuna giden numunede kart bugünkü gibi kalır.
export interface NumuneYolu { istasyon: string | null; teslim: { at: number; kisi: string } | null }
const saatDakika = (t: number) => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
export function numuneYoluGorevi(g: Gorev | null, yol: NumuneYolu | null): Gorev | null {
  if (!g || g.key !== 'pend' || !yol || yol.istasyon === null) return g;
  if (yol.teslim === null) {
    return { ...g, tone: 'hold', icon: 'truck', t: `Numune yolda · ${yol.istasyon}`, adimlar: [{ ad: 'Yolda', durum: 'simdi' }, { ad: 'Kalitede', durum: 'bekliyor' }, { ad: 'Karar', durum: 'bekliyor' }] };
  }
  const kim = yol.teslim.kisi ? ` · ${yol.teslim.kisi}` : '';
  return {
    ...g, tone: 'done', icon: 'cube', t: `Numune kalitede · teslim ${saatDakika(yol.teslim.at)}`, d: `${g.d}${kim}`,
    adimlar: [{ ad: 'Yolda', durum: 'bitti' }, { ad: 'Kalitede', durum: 'simdi' }, { ad: 'Karar', durum: 'bekliyor' }],
  };
}

// 3718 a: kalite istasyonunda refakat kartı okutulunca stokta alınan teslimler bu olayla kalite görünümüne gider; görünüm yoldaki numunesini
// (stok teslimi alınanlardan biriyse) "okutma" yoluyla teslim alır.
export const NUMUNE_KART_TESLIMI_OLAYI = 'arkon:numune-kart-teslimi';
export const okutulanNumuneler = <T extends object>(numuneler: readonly T[], teslimIdler: readonly number[]): T[] =>
  numuneler.filter((r) => { const t = (r as { numuneTeslim?: { id?: unknown } }).numuneTeslim; return typeof t?.id === 'number' && teslimIdler.includes(t.id); });
const gecti = (m: Meas | undefined): boolean => !!(m && (m.ok || m.dev));
export const ilkParcaKapisi = (o: Pick<Is, 'pkg' | 'meas'>): PlanItem[] => ilkParcaKalemleri(o).filter((b) => !gecti((o.meas || {})[b.id]));
// TMI'nin adımdaki ilk parça kapısı (sunucu `ilkParcaGereksinimi`): kontrol planı boş olsa da sağlam sayım kalite kararına kadar bekler.
export const tmiIlkParcaGerekli = (p: { tmi?: unknown } | null | undefined): boolean =>
  !!p && !!p.tmi && typeof p.tmi === 'object' && (p.tmi as { ilkParcaGerekli?: unknown }).ilkParcaGerekli === true;

// Numune çizgisi (664): sayıyla tekrarlanan kuralda aralığın başından bu yana sayılan parça ve sıradaki numunenin parça sırası, süreli
// kuralda geçen dakika. Hesap kontrolTakvimi ile aynıdır (taban: işe dönüşte sayılmış parçalar); ilk, son ve vardiya kuralında çizgi yok.
// Sıklık kalan adedi aşınca (700 a) tek ara numune vardır; alındıktan sonra çizgi yok.
export function numuneAraligi(
  r: ReturnType<typeof numunePlani>[number], o: Pick<Is, 'good' | 'baseGood' | 'startedAt'> & Partial<Pick<Is, 'target'>>, simdi: number,
): SeritAraligi | null {
  if (r.when === 'every') {
    const taban = o.baseGood ?? 0;
    const a = araNumuneSikligi(r.n, (o.target || 0) - taban);
    const N = a.n;
    const c = Math.max(0, o.good - taban);
    if (a.tek && c >= N) return null;
    return { n: N, birim: 'parça', gecen: c % N, hedef: taban + (Math.floor(c / N) + 1) * N };
  }
  if (r.when === 'time') {
    if (!o.startedAt) return null;
    const M = Math.max(1, r.n || 60);
    return { n: M, birim: 'dk', gecen: Math.floor(((simdi - o.startedAt) / 60000) % M), hedef: null };
  }
  return null;
}

type TakvimIsi = Pick<Is, 'pkg' | 'meas' | 'state' | 'pendingItems' | 'baseGood' | 'good' | 'cycle' | 'startedAt' | 'target'>;

// Hangi kontrollerin zamanı geldi, kim ölçecek (dueControls). `vardiyaBasi` şimdiki vardiyanın başlangıcıdır.
export function kontrolTakvimi(o: TakvimIsi | null | undefined, simdi: number, vardiyaBasi: number): KontrolTakvimi {
  if (!o || !o.pkg || !o.pkg.plan) return { due: [], next: null, who: {}, why: {} };
  const pkg = o.pkg;
  const meas = o.meas || {};
  const aktifIs = o.state === 'running' || o.state === 'setup' || o.state === 'paused';
  const calisiyor = o.state === 'running';
  const bekleyen = new Set(o.pendingItems || []);
  const due = new Map<number, PlanItem>();
  const who: Record<number, Olcen> = {};
  const why: Record<number, string> = {};
  let next: SiradakiKontrol | null = null;
  const ekle = (b: PlanItem, w: Olcen, l: string) => {
    if (bekleyen.has(b.id)) return;
    if (!due.has(b.id)) { due.set(b.id, b); who[b.id] = w; why[b.id] = l; } else if (w === 'q' && why[b.id] !== TEKRAR_OLCUM) who[b.id] = 'q';
  };
  const dakikasi = (x: SiradakiKontrol) => (x.u === 'parça' ? x.v * (o.cycle || 30) / 60 : x.v);
  const dusun = (kalan: SiradakiKontrol) => { if (!next || dakikasi(kalan) < dakikasi(next)) next = kalan; };
  // Reddedilen ölçü düzeltilip yeniden ölçülene kadar sırada kalır.
  for (const b of pkg.plan) { const m = meas[b.id]; if (m && m.ok === false && !m.dev && aktifIs) ekle(b, m.who === 'op' ? 'op' : 'q', TEKRAR_OLCUM); }
  // 521 1 a: ilk parça kararı Kalite Merkezi'nindir; emir onaylıysa ilk parça ölçüsü terminalde ölçülmemiş olsa da yeniden istenmez.
  const ilkOnayli = ilkParcaKarari(pkg) === 'onay' && !yenidenIlkParcaAcik(pkg);
  for (const r of numunePlani(pkg)) {
    const olculer = numuneOlculeri(pkg, r);
    const L = numuneEtiketi(r);
    if (r.when === 'first') { if (aktifIs && !ilkOnayli) olculer.forEach((b) => { if (!gecti(meas[b.id])) ekle(b, siradakiOlcen(r, 0), L); }); continue; }
    if (r.when === 'every') {
      const taban = o.baseGood ?? 0;
      // 700 a: sıklık kalan adedi aşarsa ara numune kalanın ortasında bir kez istenir.
      const a = araNumuneSikligi(r.n, (o.target || 0) - taban);
      const N = a.n;
      const c = o.good - taban;
      const k = a.tek ? Math.min(1, Math.floor(c / N)) : Math.floor(c / N);
      const acik = k >= 1 ? olculer.filter((b) => { const m = meas[b.id]; return !(m && (m.cnt ?? -1) >= taban + k * N); }) : [];
      if (acik.length && calisiyor) acik.forEach((b) => ekle(b, siradakiOlcen(r, k - 1), `${L} · ${k}. numune`));
      else if (olculer.length && !(a.tek && k >= 1)) dusun({ v: N - (c % N), u: 'parça', b: olculer[0]!, who: siradakiOlcen(r, k) });
      continue;
    }
    if (r.when === 'time') {
      const M = Math.max(1, r.n || 60) * 60e3;
      const t0 = o.startedAt;
      if (!t0) continue;
      const k = Math.floor((simdi - t0) / M);
      const tetik = t0 + k * M;
      const acik = k >= 1 ? olculer.filter((b) => { const m = meas[b.id]; return !(m && (m.at ?? -Infinity) >= tetik); }) : [];
      if (acik.length && calisiyor) acik.forEach((b) => ekle(b, siradakiOlcen(r, k - 1), L));
      else if (olculer.length) dusun({ v: Math.max(0, Math.ceil((t0 + (k + 1) * M - simdi) / 60000)), u: 'dk', b: olculer[0]!, who: siradakiOlcen(r, k) });
      continue;
    }
    if (r.when === 'shift') {
      const k = Math.floor(vardiyaBasi / 288e5);
      if (aktifIs) olculer.forEach((b) => { const m = meas[b.id]; if (!(m && (m.at ?? -Infinity) >= vardiyaBasi)) ekle(b, siradakiOlcen(r, k), L); });
      continue;
    }
    if (r.when === 'last') {
      if (aktifIs && o.target - o.good <= 1) olculer.forEach((b) => { const m = meas[b.id]; if (!(m && (m.cnt ?? -1) >= o.target - 1)) ekle(b, siradakiOlcen(r, 0), L); });
      else if (olculer.length) dusun({ v: Math.max(0, o.target - 1 - o.good), u: 'parça', b: olculer[0]!, who: siradakiOlcen(r, 0) });
    }
  }
  const liste = Array.from(due.values()).sort((a, b) => (b.crit ? 1 : 0) - (a.crit ? 1 : 0));
  return { due: liste, next, who, why };
}

/* ── sonraki işe hazırlık (4272: liste ve işaretler sunucuda, operator-hazirligi.ts) ── */
// Liste boşsa ya da okunamadıysa (CORE dışı iş, bağlantı yok) hazırlık metni yazılmaz.
export const hazirlikMetni = (o: Pick<Is, 'hazirlik'>): string | null => (o.hazirlik && o.hazirlik.y > 0 ? `${String(o.hazirlik.x)}/${String(o.hazirlik.y)}` : null);
const hazirlikEki = (o: Pick<Is, 'hazirlik'>): string => { const m = hazirlikMetni(o); return m === null ? '' : ` · hazırlık ${m}`; };
// D-01: işaretli maddeler listenin yarısından azsa (bugünkü 2/4 oranı).
export const hazirlikYarimdanAz = (o: Pick<Is, 'hazirlik'>): boolean => !!o.hazirlik && o.hazirlik.y > 0 && o.hazirlik.x * 2 < o.hazirlik.y;

/* ── "Şimdi" kartı (nextTask) ── */
type GorevIsi = Is & { _skip?: boolean };

export const BOS_ISTASYON = { t: 'Bu istasyonda iş yok', d: 'Hazırlıktan bu istasyona paket gönderilince burada görünür · istasyonu değiştirmek için üst çubuktaki adına dokun' };
export type GorevTuru = 'bos' | 'firin' | 'kit' | 'lot' | 'ret' | 'numunede' | 'hazirlik' | 'ilkSay' | 'bitti' | 'durus' | 'takim' | 'olc' | 'numune'
  | 'kararda' | 'devam' | 'basla' | 'ilkGonder' | 'ilkOnay' | 'sonraki' | 'surer';
const HIC: ReadonlySet<GorevTuru> = new Set();
export const siradakiGorev = (o: GorevIsi | null | undefined, D: KontrolTakvimi, siradaki: Is | null | undefined, ilk: IlkParcaDurumu | undefined, simdi: number): Gorev | null =>
  gorevSec(o, D, siradaki, ilk, simdi, HIC)?.[1] ?? null;
// atla: önce söylenmiş görevler; aynı kurallar bir sonrakini verir (simdi.ts bütün görevleri böyle toplar).
export function gorevSec(
  o: GorevIsi | null | undefined, D: KontrolTakvimi, siradaki: Is | null | undefined, ilk: IlkParcaDurumu | undefined, simdi: number, atla: ReadonlySet<GorevTuru>,
): [GorevTuru, Gorev] | null {
  if (!o) return null;
  if (o.empty) return atla.has('bos') ? null : ['bos', { tone: 'idle', icon: 'layers', ...BOS_ISTASYON, quiet: true }];
  const RL = isKurallari(o.pkg);
  const tur = isTuru(o.pkg);
  const sr = (o.sr || {}) as { rack?: { stage?: string; t0: number; n: number }; insp?: { ok: boolean }[] };
  const ayar = istasyonAyari(o.pkg);
  if (o.state === 'running' || o.state === 'setup' || o.state === 'paused') {
    if (!atla.has('firin') && tur === 'boya' && sr.rack && sr.rack.stage === 'oven' && simdi - sr.rack.t0 >= ayar.cureMin * 60000) return ['firin', { tone: 'hazard', icon: 'thermometer', t: 'Fırın süresi doldu', d: `${sr.rack.n} parçalık askıyı çıkar`, act: 'st', btn: 'Boya paneli', pulse: true }];
    if (!atla.has('kit') && (tur === 'depo' && (ayar.items || []).length && o.good >= ayar.items.length)) return ['kit', { tone: 'run', icon: 'check', t: 'Toplama tamamlandı', d: 'Kiti teslim et ve işi bitir', act: 'finish', btn: ISI_BITIR }];
    if (!atla.has('lot') && tur === 'kalite' && (sr.insp || []).length >= ayar.n) {
      const red = (sr.insp || []).filter((r) => !r.ok).length;
      const kabul = red <= ayar.ac;
      return ['lot', { tone: kabul ? 'run' : 'stop', icon: kabul ? 'check' : 'x', t: `Lot kararı: ${kabul ? 'KABUL' : 'RED'}`, d: `${red} red / ${(sr.insp || []).length} numune · işi bitir`, act: 'finish', btn: ISI_BITIR }];
    }
  }
  const ilkKapi = ilkParcaKapisi(o);
  const asinan = RL.prod.tools.find((t) => o.good - ((o.toolsAt || {})[t.id] || 0) >= t.life);
  const karar = o.lastDecision;
  if (!atla.has('ret') && karar && karar.status === 'rejected' && karar.km && !karar.ack) return ['ret', { tone: 'hazard', icon: 'alert', t: karar.note ?? '', d: KALITE_MERKEZI_RET_UYARISI, act: 'ack', btn: 'Anladım', key: 'kmret' }];
  if (!atla.has('ret') && karar && karar.status === 'rejected' && !karar.ack) return ['ret', { tone: 'stop', icon: 'x', t: `Kalite RED · ${karar.bad}`, d: `${karar.note ? `${karar.note} · ` : ''}Makineyi durdur, düzelt ve yeni numune gönder`, act: 'stop', btn: 'Durdur', act2: 'ack', btn2: 'Anladım', pulse: true, key: 'rej' }];
  if (!atla.has('numunede') && o.pendingReq) {
    const ek = ilk && ilk.acik
      ? (ilk.yeniden ? ' · üretim uyarıyla sürer, karar gelene kadar sağlam sayılmaz' : ` · üretim sürer, sağlam parçalar Kalite Merkezi kararını bekler${kararBekleyenEki(ilk)}`)
      : ' · üretim devam edebilir';
    return ['numunede', { tone: 'done', icon: 'target', t: `Numune kalitede · ${(o.pendingItems || []).length} ölçü`, d: `Bekleme ${sure((simdi - (o.pendingAt ?? simdi)) / 1000).slice(3)}${ek}`, act: null, quiet: true, key: 'pend' }];
  }
  // İlk parça Başlat'tan sonra üretilir, önce sağlam sayılır sonra kaliteye gider: numune stoktan teslim edilir.
  if (!atla.has('hazirlik') && ilk && ilk.acik && ilkKapi.length && o.state === 'setup' && !o.hazirlikDurdu) return ['hazirlik', { tone: 'hazard', icon: 'wrench', t: 'Hazırlık yapılıyor', d: 'Hazırlık bitince başlat · ilk parçayı say ve kaliteye gönder', act: 'start', btn: 'Başlat' }];
  if (!atla.has('ilkSay') && ilk && ilk.acik && ilk.sayilan < 1 && o.state === 'running') return ['ilkSay', { tone: 'hazard', icon: 'plus', t: 'İlk parçayı say', d: 'İlk parça bitince İyi +1 · sonra kaliteye gönder', act: null, quiet: true, key: 'ilk' }];
  const kalanDk = kalanAdet(o.target, o.good, o.scrap) * (o.cycle || 30) / 60;
  const nx = D.next ? `Sıradaki kontrol: ${D.next.b.nom} · ${D.next.v} ${D.next.u} sonra${D.next.who ? ` · ${D.next.who === 'op' ? 'sen ölçeceksin' : 'kaliteye'}` : ''}` : null;
  if (o.state === 'done') return atla.has('bitti') ? null : ['bitti', { tone: 'done', icon: 'next', t: 'Sıradaki işe geç', d: siradaki ? `${siradaki.no} · ${siradaki.part}${hazirlikEki(siradaki)}` : 'Kuyrukta iş yok', act: 'next', btn: 'Geç' }];
  if (!atla.has('durus') && gorunenHal(o) === HAZIRLIK_DURDU) return ['durus', { tone: 'stop', icon: 'wrench', t: 'Hazırlık durdu', d: 'Sorun giderildiyse hazırlığa devam et · yardım gerekiyorsa çağrı aç', act: 'setup', btn: 'Hazırlığa devam', act2: 'call', btn2: 'Çağrı aç' }];
  if (!atla.has('durus') && o.state === 'stopped') return ['durus', { tone: 'stop', icon: 'rotate', t: 'Makine duruşta', d: 'Sorun giderildiyse yeniden başlat · yardım gerekiyorsa çağrı aç', act: 'restart', btn: 'Yeniden başlat', act2: 'call', btn2: 'Çağrı' }];
  if (!atla.has('takim') && asinan && o.state !== 'queued') return ['takim', { tone: 'stop', icon: 'tool', t: `Takım ömrü doldu · ${asinan.name}`, d: `${sayi(asinan.life)} parça işlendi · takımı değiştir, ofseti doğrula`, act: 'tool', btn: 'Değiştirildi', toolId: asinan.id, key: `tool:${asinan.id}:${(o.toolsAt || {})[asinan.id] || 0}` }];
  const qd = D.due.filter((b) => D.who[b.id] !== 'op');
  const od = D.due.filter((b) => D.who[b.id] === 'op');
  const ilkUc = (l: PlanItem[]) => l.map((x) => x.nom).slice(0, 3).join(', ') + (l.length > 3 ? '…' : '');
  if (!atla.has('olc') && od.length && (!qd.length || atla.has('numune'))) {
    const kritik = od.some((x) => x.crit);
    return ['olc', { tone: kritik ? 'stop' : 'run', icon: 'ruler', t: `Ölçüm sırası sende · ${ilkUc(od)}`, d: `${kritik ? 'KRİTİK · ' : ''}${D.why[od[0]!.id] || ''} · resimde balona dokun, değeri gir · ${od.length} ölçü`, act: 'measure', btn: 'Ölç', id: od[0]!.id, pulse: true, key: 'opdue' }];
  }
  if (!atla.has('numune') && qd.length) {
    const b = qd[0]!;
    const kritik = qd.some((x) => x.crit);
    return ['numune', { tone: kritik ? 'stop' : 'hazard', icon: 'target', t: `${ilkKapi.some((x) => x.id === b.id) ? 'İlk parça numunesi · ' : 'Numune zamanı · '}${ilkUc(qd)}`, d: `${kritik ? 'KRİTİK · ' : ''}Parçayı al, kaliteye gönder · ${qd.length} ölçü`, act: 'sample', btn: 'Kaliteye gönder', pulse: true, key: 'due' }];
  }
  if (!atla.has('kararda') && ilk && ilk.tmi && ilk.sayilan > 0 && o.state === 'running') return ['kararda', { tone: 'hazard', icon: 'target', t: ILK_PARCA_KARAR_BEKLIYOR_ILETISI, d: `Üretim sürer · ilk parça kararı Kalite Merkezi'nde verilir${kararBekleyenEki(ilk)}`, act: null, quiet: true, key: 'kbt' }];
  if (!atla.has('kararda') && ilk && ilk.acik && !ilk.yeniden && ilk.sayilan > 1 && o.state === 'running') return ['kararda', { tone: 'hazard', icon: 'target', t: ILK_PARCA_KARAR_BEKLIYOR_ILETISI, d: `Üretim sürer · kalite kararıyla sağlama ya da redde geçer${kararBekleyenEki(ilk)}`, act: null, quiet: true, key: 'kb' }];
  if (!atla.has('devam') && o.state === 'paused') return ['devam', { tone: 'hold', icon: 'play', t: 'İş duraklatıldı', d: `Hazır olduğunda devam et${nx ? ` · ${nx}` : ''}`, act: 'resume', btn: 'Devam et' }];
  if (o.state === 'queued') {
    if (atla.has('basla')) return null;
    const devam = devamBilgisi(o.pkg);
    if (devam !== null && ilkKapi.length === 0) return ['basla', { tone: 'run', icon: 'play', t: gelenParcaMetni(o.target), d: devamToplami(devam, 0), act: 'start', btn: DEVAM_ET }];
    return ['basla', ilkKapi.length
      ? { tone: 'hazard', icon: 'wrench', t: 'Hazırlığa başla', d: `İlk parça Başlat'tan sonra kaliteye gider · ${ilkKapi.length} ölçü`, act: 'setup', btn: 'Hazırlığa geç' }
      : { tone: 'run', icon: 'play', t: 'İşi başlat', d: o.pkg ? `Paket hazır · Rev ${o.pkg.rev}` : 'Hazır olduğunda başlat', act: 'start', btn: 'Başlat' }];
  }
  if (o.state === 'setup') {
    if (o.hazirlikDurdu || atla.has('hazirlik') || atla.has('ilkGonder') || atla.has('ilkOnay')) return null;
    if (ilkKapi.length) return ['ilkGonder', { tone: 'hazard', icon: 'wrench', t: 'Hazırlık yapılıyor', d: 'İlk parçayı işle, sonra kaliteye gönder', act: 'sample', btn: 'İlk parçayı gönder' }];
    // 4650: "onaylandı" yalnız kayıtlı Kalite Merkezi onayıyla (yeniden ilk parça istenmemişse) yazılır; ölçü listesinin boş olması onay
    // değildir (planda ilk parça ölçüsü yok ya da karar CORE'da bekleniyor olabilir).
    if (ilkParcaKarari(o.pkg) === 'onay' && !yenidenIlkParcaAcik(o.pkg)) return ['ilkOnay', { tone: 'run', icon: 'check', t: 'İlk parça onaylandı', d: 'Kalite onayı geldi · üretime geçebilirsin', act: 'start', btn: 'Üretime geç' }];
    if (ilk && (ilk.acik || ilk.tmi)) return ['hazirlik', { tone: 'hazard', icon: 'wrench', t: 'Hazırlık yapılıyor', d: 'Hazırlık bitince başlat · ilk parçayı say, kalite kararını bekle', act: 'start', btn: 'Başlat' }];
    return ['hazirlik', { tone: 'hazard', icon: 'wrench', t: 'Hazırlık yapılıyor', d: 'Hazırlık bitince üretime geç', act: 'start', btn: 'Üretime geç' }];
  }
  if (!atla.has('sonraki') && siradaki && kalanDk < 45) return ['sonraki', { tone: 'done', icon: 'layers', t: 'Sıradaki işe hazırlan', d: `${siradaki.no} · ${siradaki.part} · ${Math.round(kalanDk)} dk sonra${hazirlikEki(siradaki)}`, act: 'prepnext', btn: 'Hazırla', dismiss: true, key: 'prep' }];
  return ['surer', { tone: 'run', icon: 'gauge', t: 'Üretim sürüyor', d: nx || 'Planlı kontrol yok', act: siradaki ? 'prepnext' : null, btn: siradaki ? 'Sonraki iş' : null, quiet: true }];
}

/* ── uyarılar (operator.ts wKey, dueWarns) ── */
export const uyariAnahtari = (w: Pick<Uyari, 'when' | 'n'>, x: Pick<Is, 'good'>): number => (w.when === 'every' && (w.n ?? 0) > 0 ? Math.floor(x.good / w.n!) : 0);

export function zamaniGelenUyarilar(uyarilar: readonly Uyari[], o: Is, simdi: number, since: number, vardiyaBasi: number): Uyari[] {
  return uyarilar.filter((w) => {
    if (!w.t || !w.t.trim()) return false;
    const a = (o.acks || {})[w.id];
    const calisiyor = o.state === 'running';
    const n = w.n ?? 0;
    if (w.when === 'every') return calisiyor && n > 0 && o.good >= n && (!a || uyariAnahtari(w, o) > (a.k || 0));
    if (w.when === 'interval') return calisiyor && n > 0 && simdi - (a ? a.at : (o.startedAt || since)) >= n * 60000;
    if (w.when === 'shift') return (calisiyor || o.state === 'setup') && (!a || a.at < vardiyaBasi);
    if (w.when === 'tool') return !!o.toolEvt && (!a || a.at < o.toolEvt);
    return false;
  });
}
// Başlamadan önce okunacak uyarılar: bu paket sürümünde onaylanmamış olanlar.
export const baslangicUyarilari = (uyarilar: readonly Uyari[], o: Is): Uyari[] =>
  uyarilar.filter((w) => w.t && w.t.trim() && w.when === 'start' && !((o.acks || {})[w.id] && (o.acks || {})[w.id]!.v === (o.pkg && o.pkg.version)));

/* ── takım ömrü ── */
// Ömrünün uyarı eşiğini geçen takımlar (henüz söylenmemiş olanları ekran ayıklar).
export function takimUyarilari(o: Pick<Is, 'good' | 'toolsAt' | 'no'>, takimlar: readonly { id: string; name: string; life: number; warnPct: number }[]): { anahtar: string; metin: string }[] {
  const cikti: { anahtar: string; metin: string }[] = [];
  for (const t of takimlar) {
    const taban = (o.toolsAt || {})[t.id] || 0;
    const kullanilan = o.good - taban;
    const yuzde = kullanilan / t.life * 100;
    if (yuzde >= t.warnPct && yuzde < 100) cikti.push({ anahtar: `${o.no}:${t.id}:${taban}w`, metin: `${t.name} ömrünün %${Math.round(yuzde)}’inde · ${t.life - kullanilan} parça kaldı` });
  }
  return cikti;
}
// Sayacı olmayan takımlar işin şimdiki sayısının ömre göre tabanıyla başlar.
export const eksikTakimTabanlari = (o: Pick<Is, 'good' | 'toolsAt'>, takimlar: readonly { id: string; life: number }[]): Record<string, number> | null => {
  const eksik = takimlar.filter((t) => (o.toolsAt || {})[t.id] == null);
  return eksik.length ? { ...o.toolsAt, ...Object.fromEntries(eksik.map((t) => [t.id, o.good - (o.good % t.life)])) } : null;
};

/* ── duruş nedeni önerileri (reasonSuggest) ── */
export interface OneriGirdisi {
  o: Is; D: KontrolTakvimi; takimlar: readonly { id: string; name: string; life: number }[];
  planliDurus: { reason?: string; title?: string } | null; molada: boolean;
  sonDurusNedeni: string | null; siradaki: Is | null | undefined;
  molaKodu?: string | null;
}
const MOLA_KODU = 'D-09';
// Nedenin adı ve numarası değişebilir; listede değişmeyen anahtar varsa mola nedeni ondan bulunur. Anahtarlı listede mola yoksa önerilmez.
export function molaNedeni(nedenler: readonly { code: string; k?: string | null }[]): string | null {
  return nedenler.some((r) => r.k) ? nedenler.find((r) => r.k === 'mola')?.code ?? null : MOLA_KODU;
}
export function durusOnerileri(g: OneriGirdisi): { code: string; why: string }[] {
  const { o, D } = g;
  const cikti: { code: string; why: string }[] = [];
  // 4215 b: bekleyen ilk parça ölçüsü ölçü sıklığından değil, terminalin uyguladığı numune planından okunur.
  const ilkBekleyen = !!o.pkg && numunePlani(o.pkg).some((r) => r.when === 'first' && numuneOlculeri(o.pkg!, r).some((b) => !(o.meas || {})[b.id]));
  if (ilkBekleyen || D.due.length) cikti.push({ code: 'D-05', why: 'Bekleyen kalite kontrolü var' });
  for (const t of g.takimlar) {
    const kalan = t.life - (o.good - ((o.toolsAt || {})[t.id] || 0));
    if (kalan < t.life * 0.12) cikti.push({ code: 'D-04', why: `${t.name} ömrü: ${Math.max(0, kalan)} parça kaldı` });
  }
  if (g.planliDurus && g.planliDurus.reason) cikti.unshift({ code: g.planliDurus.reason, why: `Takvimde planlı: ${g.planliDurus.title || ''}` });
  const mola = g.molaKodu === undefined ? MOLA_KODU : g.molaKodu;
  if (g.molada && mola !== null) cikti.push({ code: mola, why: 'Mola saati' });
  if (g.sonDurusNedeni) cikti.push({ code: g.sonDurusNedeni, why: 'Son duruş nedeni' });
  if (g.siradaki && hazirlikYarimdanAz(g.siradaki) && Math.max(0, o.target - o.good) < 30) cikti.push({ code: 'D-01', why: 'Sıradaki iş için malzeme hazır değil' });
  return cikti;
}

/* ── durum düğmeleri (bilesenler.ts Orbs) ── */
export interface DurumDugmesi { key: string; eylem: GorevEylemi; simge: SimgeAdi; etiket: string; ton: Ton; ana?: boolean; tut?: boolean; kapali?: true }
// 3050 a: beklemedeki emirde adım başlamaz, hazırlığa geçilmez, duraklamış ya da durmuş adım sürmez; çalışan adım duraklatılır, durdurulur, biter.
export const BEKLEMEDE_KAPALI: ReadonlySet<GorevEylemi> = new Set<GorevEylemi>(['start', 'resume', 'restart', 'setup', 'yeniden-ac']);
export function durumDugmeleri(durum: string, beklemede = false): DurumDugmesi[] {
  const l = durumDugmeleriHam(durum);
  return beklemede ? l.map((d) => (BEKLEMEDE_KAPALI.has(d.eylem) ? { ...d, kapali: true as const } : d)) : l;
}
// Beklemenin nasıl kalkacağı. Değişiklik emri kararını operatör de emri düzenleyen de kaldıramaz (4943).
function beklemeCikisi(bekletme: string): string {
  switch (degisiklikBeklemesi(bekletme)) {
    case 'bekliyor': return 'kararı yetkili Değişiklik Yönetimi’nde verir';
    case 'kesin': return 'bu emir üretilmeyecek, planlamaya haber verin';
    case null: return 'bekletmeyi emri düzenleyen kaldırır';
  }
}
// Beklemedeki emirde başlatan görev yerine bekletme görünür (sunucu da reddeder; ekran önce söyler).
export function bekletmeGorevi(g: Gorev | null, bekletme: string | null | undefined): Gorev | null {
  if (!bekletme || g === null || !g.act || !BEKLEMEDE_KAPALI.has(g.act)) return g;
  return { tone: 'hold', icon: 'pause', t: 'Emir beklemede', d: `${bekletme} · adım başlatılamaz; ${beklemeCikisi(bekletme)}`, act: null, quiet: true, key: 'beklet' };
}
// 4471 D2: kapalı başlatma düğmesinin nedeni düğmenin yanında tam yazar (bant ve durum etiketi darda kesilir).
export function bekletmeNotu(durum: string, bekletme: string | null | undefined, kilitli: boolean): string | null {
  if (!kilitli || !bekletme || !durumDugmeleriHam(durum).some((d) => BEKLEMEDE_KAPALI.has(d.eylem))) return null;
  const cikis = beklemeCikisi(bekletme);
  return `Başlatılamaz, emir beklemede: ${bekletme}. ${cikis.charAt(0).toLocaleUpperCase('tr')}${cikis.slice(1)}.`;
}
function durumDugmeleriHam(durum: string): DurumDugmesi[] {
  if (durum === 'queued') return [
    { key: 'su', eylem: 'setup', simge: 'wrench', etiket: 'Hazırlık', ton: 'hazard' },
    { key: 's', eylem: 'start', simge: 'play', etiket: 'İşi Başlat', ton: 'run', ana: true },
  ];
  if (durum === 'setup') return [
    { key: 's', eylem: 'start', simge: 'play', etiket: 'Üretime Geç', ton: 'run', ana: true },
    { key: 'x', eylem: 'stop', simge: 'stop', etiket: 'Durdur', ton: 'stop' },
  ];
  if (durum === HAZIRLIK_DURDU) return [
    { key: 'su', eylem: 'setup', simge: 'wrench', etiket: 'Hazırlığa devam', ton: 'hazard', ana: true },
    { key: 's', eylem: 'start', simge: 'play', etiket: 'Üretime Geç', ton: 'run' },
  ];
  if (durum === 'running') return [
    // 2000 b: ana düğme Durdur; dokununca neden penceresi açılır, kayıt bildirimden geri alınır. 4649 a: nedensiz Duraklat yoktur,
    // duruşun tek yolu nedenli Durdur (duraklatılmış eski iş yalnız Devam Et ile sürer).
    { key: 'x', eylem: 'stop', simge: 'stop', etiket: 'Durdur', ton: 'stop', ana: true },
    { key: 'f', eylem: 'finish', simge: 'flag', etiket: ISI_BITIR, ton: 'done', tut: true },
  ];
  // 4649 1a: eski duraklatılmış iş yalnız Devam Et ile sürer (CORE duraklamış işi durdurmaz: DURAKLI_DURDUR) ya da bitirilir.
  if (durum === 'paused') return [
    { key: 'r', eylem: 'resume', simge: 'play', etiket: 'Devam Et', ton: 'run', ana: true },
    { key: 'f', eylem: 'finish', simge: 'flag', etiket: ISI_BITIR, ton: 'done', tut: true },
  ];
  if (durum === 'stopped') return [
    { key: 'r', eylem: 'restart', simge: 'rotate', etiket: 'Yeniden Başlat', ton: 'run', ana: true },
    { key: 'f', eylem: 'finish', simge: 'flag', etiket: ISI_BITIR, ton: 'done', tut: true },
  ];
  return [{ key: 'n', eylem: 'next', simge: 'next', etiket: 'Sıradaki İş', ton: 'hazard', ana: true }];
}
// 4637 F2 a: geri alınabilir son işlemin iletisi tuş sütununda bu kadar durur (listedeki kendi süresindedir).
export const GERI_AL_TUS_MS = 5000;
// 3583 Y4: eylem satırı sabit üç yuvadır (Başlat ya da Durdur · Durdur ya da Hazırlık · Bitir). Durumun düğmesi olmayan yuva yerinde
// pasif kalır; yuva yer değiştirmez, çünkü düğme sayısı durumla oynayınca operatörün parmağı yanlış düğmeye düşüyordu.
export type DugmeYuvasi = 'ana' | 'ara' | 'bitir';
export interface SabitDugme extends DurumDugmesi { yuva: DugmeYuvasi }
const YEDEK_ARA: DurumDugmesi = { key: 'ara', eylem: 'setup', simge: 'wrench', etiket: 'Hazırlık', ton: 'hazard', kapali: true };
const YEDEK_BITIR: DurumDugmesi = { key: 'bitir', eylem: 'finish', simge: 'flag', etiket: ISI_BITIR, ton: 'done', tut: true, kapali: true };
export function sabitDugmeler(durum: string, beklemede = false): SabitDugme[] {
  const l = durumDugmeleri(durum, beklemede);
  const ana = l.find((d) => d.ana) ?? l[0]!;
  const bitir = l.find((d) => d.eylem === 'finish') ?? YEDEK_BITIR;
  const ara = l.find((d) => d !== ana && d.eylem !== 'finish') ?? YEDEK_ARA;
  return [{ ...ana, key: 'ana', yuva: 'ana' }, { ...ara, key: 'ara', yuva: 'ara' }, { ...bitir, key: 'bitir', yuva: 'bitir' }];
}
// Telefonun alt eylem çubuğu (618, 615-1 b): üç yuva da çubuktadır. Durdur dokunuşla duruş nedeni penceresini açar, orada onaylanır;
// Bitir basılı tutulur ve dar ekranda ilk bakışta görünsün diye kaydırılan sayfada değil çubuktadır (4160).
export function cubukDugmeleri(durum: string, beklemede = false): SabitDugme[] {
  return sabitDugmeler(durum, beklemede).map((d) => (d.yuva === 'bitir' ? d : (({ tut: _tut, ...g }) => g)(d)));
}
// 4294 (M14, sürüm 2b): telefonda tek tuş. Üst sıra "şimdi ne yapılır": geniş tuş (bekleyen işte Başlat, duraklamışta Devam, iş sürerken
// İyi +1, hedef dolunca Bitir; 4649 a: yuvarlak Duraklat kalktı); alt sıra ikincil küçük düğmeler (Hurda +1, Bitir, Durdur, Hazırlık). O durumda
// çalışmayan düğme çizilmez; koşulla kapalı olan (beklemede, sayım kapalı) kapalı çizilir. Bitir her yerde basılı tutulur (4160). Hedef dolunca İyi +1 kaybolmaz: hedef aşımı "Uyarıyla geç"te alt sıraya iner, "Durdur"da çizilmez (T5).
// SmartES sayımlı işte geniş tuş yoktur, bilgi yazar; Bitir alt sırada kalır (B2).
export type TekTusOgesi = { tur: 'durum'; d: DurumDugmesi } | { tur: 'iyi' } | { tur: 'hurda' } | { tur: 'bilgi' } | { tur: 'cagri' };
// Hedef dolmadan bitirme alt çubukta değildir (`diger`): yanlışlıkla basılmaz, sayım tuşlarının yerini almaz. Hedefi bilinmeyen ve SmartES'ten
// sayılan işte Bitir'in başka yeri olmadığından çubukta kalır.
export interface TekTusDuzeni { genis: TekTusOgesi | null; yuvarlak: DurumDugmesi | null; alt: TekTusOgesi[]; diger: DurumDugmesi | null }
// 4755: CORE iş emrinin hedefi hep bilinir; 0 ise işlenecek parça yoktur (hepsi hatalı ayrıldı ya da önceki adımdan sağlam gelmedi).
// Terminale özgü pakette 0 hedefin girilmediğini söyler.
export const hedefiSifirMi = (o: Pick<Is, 'target'> & { pkg?: Is['pkg'] | undefined }): boolean => o.target === 0 && tmiIsEmriId(o.pkg) !== null;
// 4695: hedef dolunca terminal işi bitirmeye yönlendirir. Hedefi bilinmeyen işte dolu sayılmaz.
export const hedefDoluMu = (o: Pick<Is, 'target' | 'good'> & { pkg?: Is['pkg'] | undefined }): boolean => (o.target > 0 ? o.good >= o.target : hedefiSifirMi(o));
export const DEVAM_ET = 'Devam et';
export const HEDEF_DOLDU_BITIR = 'Hedef doldu, işi bitir';
export const PARCA_YOK_BITIR = 'Parça kalmadı, işi bitir';
export const FAZLA_ARTI = 'Fazla +1';
// Hedefi aşan girişte (toplu giriş, sayı düzeltme) ikinci onaydan önce söylenen metin; aşmıyorsa null.
export function fazlaMetni(yeniIyi: number, hedef: number, hedefVar = hedef > 0): string | null {
  return hedefVar && yeniIyi > hedef ? `Hedef ${sayi(hedef)}, bu girişle ${sayi(yeniIyi - hedef)} adet fazla olur.` : null;
}
// Hurda (hatalı) yalnız başlamış ve durmamış işte sayılır; hazırlık hurdası da sayılır (sayimKapaliNedeni).
const HURDA_SAYILIR: ReadonlySet<string> = new Set(['running', 'paused', 'setup']);
export function tekTusDuzeni(durum: string, s: {
  beklemede: boolean; hedefDolu: boolean; hedefKipi: 'durdur' | 'sor' | 'gec'; iyiVar: boolean; hurdaVar: boolean; smartesSayim: boolean; eksikBitti?: boolean; parcaYok?: boolean; hedefsiz?: boolean; cagri?: boolean;
}): TekTusDuzeni {
  const l = durumDugmeleri(durum, s.beklemede);
  const bul = (e: GorevEylemi): DurumDugmesi | null => l.find((d) => d.eylem === e) ?? null;
  const ogeler = (...d: (DurumDugmesi | null)[]): TekTusOgesi[] => d.filter((x): x is DurumDugmesi => x !== null).map((x) => ({ tur: 'durum', d: x }));
  const hurda: TekTusOgesi[] = s.hurdaVar && HURDA_SAYILIR.has(durum) ? [{ tur: 'hurda' }] : [];
  const bitir = bul('finish'), durdur = bul('stop');
  const cagri: TekTusOgesi[] = s.cagri ? [{ tur: 'cagri' }] : [];
  const [cubuktaBitir, diger] = s.hedefsiz || s.smartesSayim ? [bitir, null] : [null, bitir];
  const yenidenAc: DurumDugmesi | null = durum === 'done' && s.eksikBitti ? { key: 'ya', eylem: 'yeniden-ac', simge: 'play', etiket: DEVAM_ET, ton: 'run', ...(s.beklemede ? { kapali: true as const } : {}) } : null;
  if (durum === 'running') {
    const yuvarlak = null;
    if (s.smartesSayim) return { genis: { tur: 'bilgi' }, yuvarlak, alt: [...hurda, ...ogeler(bitir, durdur), ...cagri], diger: null };
    if (s.hedefDolu && bitir) {
      const iyi: TekTusOgesi[] = s.iyiVar && s.hedefKipi !== 'durdur' ? [{ tur: 'iyi' }] : [];
      return { genis: { tur: 'durum', d: { ...bitir, etiket: s.parcaYok ? PARCA_YOK_BITIR : HEDEF_DOLDU_BITIR } }, yuvarlak, alt: [...hurda, ...iyi, ...ogeler(durdur), ...cagri], diger: null };
    }
    return { genis: s.iyiVar ? { tur: 'iyi' } : null, yuvarlak, alt: [...hurda, ...ogeler(cubuktaBitir, durdur), ...cagri], diger };
  }
  const ana = l.find((d) => d.ana) ?? null;
  return { genis: ana && { tur: 'durum', d: ana }, yuvarlak: null, alt: [...hurda, ...ogeler(yenidenAc, cubuktaBitir, durdur, ...[bul('setup'), bul('start')].filter((d) => d !== ana)), ...cagri], diger };
}
// Durum düğmesinin geri alınabilir iletisi ve simgesi (act içindeki sözlükler).
// 3744: hazırlıkta, çalışan, duraklamış ya da duruştaki iş başlamıştır; refakat kartıyla açılması yeniden başlatma değildir.
export const isBasladiMi = (durum: string): boolean => durum !== 'queued' && durum !== 'done';

// 3784: Üretim Hazırlık işi planı ezerek başka makineye ya da kişiye verdiyse eski yerin terminali söyler; burada yapılan adet burada kalır,
// operatör son sayımı girer. Burası: seçili makine ve oturumdaki kişi; ikisi de hedefse ileti yoktur.
export function sahaDevriIletisi(
  pkg: Parameters<typeof sahaAtamasi>[0] | null | undefined, burasi: { makine: string | null; kisiId: string | null },
): string | null {
  const s = pkg ? sahaAtamasi(pkg) : null;
  // Makine bilinmiyorsa eski yer de bilinmez: iş verildiği makinede başlar, ileti çıkmaz.
  if (!s || (s.tur === 'makine' ? burasi.makine === null || burasi.makine === s.hedef : burasi.kisiId === String(s.id))) return null;
  return `Hazırlık bu işi başka yere verdi (${s.hedef}) · eski yerde yapılanın son sayımını girin`;
}
// 3744 Risk R1: başlamış işte kart okutmak yeniden başlatma değildir. Aynı kart ekrana getirir; başka kart sayımın kartını değiştirir
// (kart doldu, sıradaki kart) ve bu açıkça söylenir ki operatör hangi kartla saydığını bilsin. Telefonda ileti eylem çubuğunu örter:
// emir no bir kez yazılır, emir noyla başlayan kart etiketi yalnız son ekiyle (P2) gösterilir.
export const BASLADI_ILETI_SURESI_MS = 8000;
type KartAdi = { id: number; etiket: string | null };
export function basladiIletisi(no: string, eski: KartAdi | null, yeni: KartAdi | null): string {
  const ad = (k: KartAdi) => (k.etiket === null ? `#${String(k.id)}` : k.etiket.startsWith(`${no}-`) && k.etiket.length > no.length + 1 ? k.etiket.slice(no.length + 1) : k.etiket);
  if (eski && yeni && eski.id !== yeni.id) return `Sayım kartı ${ad(eski)} → ${ad(yeni)} · ${no} zaten başlamıştı`;
  if (!eski && yeni) return `Sayım kartı: ${ad(yeni)} · ${no} zaten başlamıştı`;
  const k = eski ?? yeni;
  return `İş zaten başladı: ${no} · ekrana getirildi${k ? ` · sayım kartı ${ad(k)}` : ''}`;
}
export const DURUM_ILETISI: Readonly<Record<string, string>> = { start: 'Üretim başladı', resume: 'Üretime devam', restart: 'Yeniden başlatıldı', pause: 'İş duraklatıldı', setup: 'Hazırlık süresi başladı' };
export const DURUM_SIMGESI: Readonly<Record<string, SimgeAdi>> = { pause: 'pause', setup: 'wrench' };
export const EYLEM_DURUMU: Readonly<Record<string, 'running' | 'paused' | 'setup'>> = { start: 'running', resume: 'running', restart: 'running', pause: 'paused', setup: 'setup' };
export const URETIM_EYLEMLERI: readonly string[] = ['start', 'resume', 'restart', 'pause', 'setup', 'stop', 'finish'];

/* ── sekmeler (operator.ts tabs, MV) ── */
export interface EkranSekmesi { id: 'st' | 'tl' | 'draw' | 'steps' | 'ana' | 'ozet' | 'prod' | 'queue' | 'isler'; l: string; simge: SimgeAdi; n?: number | null }
// 1354 a (kart #1358): Telefon profilinde sunucu çizim dosyası vermez; Resim sekmesi çizimsiz ölçü listesine döner. Sekme dosyaya değil
// kontrol planına bağlıdır: dosyası olup planı boş işte telefonda açılacak bir şey yoktur.
const resimSekmesiVar = (o: Is, panelVar: boolean, telefon: boolean): boolean => (telefon
  ? !!(o.pkg && o.pkg.plan.length)
  : !panelVar || !!(o.pkg && o.pkg.files && o.pkg.files.length));
export function isSekmeleri(
  o: Is, panelVar: boolean, panelSekmesi: string, panelSimgesi: SimgeAdi, D: KontrolTakvimi, telefon = false, isSayisi: number | null = null,
): EkranSekmesi[] {
  const l: EkranSekmesi[] = [];
  if (panelVar) l.push({ id: 'st', l: panelSekmesi, simge: panelSimgesi });
  if (resimSekmesiVar(o, panelVar, telefon)) l.push({ id: 'draw', l: telefon ? 'Ölçüler' : panelVar ? 'Resim' : 'Teknik Resim', simge: 'ruler', n: D.due.length || null });
  l.push({ id: 'steps', l: 'Adımlar', simge: 'list', n: o.pkg ? o.pkg.steps.filter((x) => x.r).length : null });
  // 3126: istasyonun işleri sağ sütunda da liste; sıradaki ve sonraki işler buradan seçilir. Varsayılan sekme değişmez.
  if (isSayisi !== null) l.push({ id: 'isler', l: 'İşler', simge: 'layers', n: isSayisi || null });
  l.push({ id: 'ana', l: 'Analiz', simge: 'chart' });
  return l;
}
// 4637: genişte sağ kenardaki açılır sekmenin adı; resim sekmesi 3B modeli de açar (TeknikResim'in kendi 3B düğmesiyle).
export const acilirSekmeAdi = (s: Pick<EkranSekmesi, 'id' | 'l'>): string => (s.id === 'draw' ? 'Resim ve ölçü' : s.l);
// 4637: saatin altındaki "bitişe kalan"; vardiya tanımsız ya da dışındaysa (ya da bitmişse) yok.
export function vardiyaKalaniMetni(v: Pick<AnlikVardiya, 'tanimsiz' | 'name' | 'e'>, simdi: number): string | null {
  if (v.tanimsiz || v.name === '—' || v.e <= simdi) return null;
  return dakikaMetni(v.e - simdi);
}
// Telefon ve dik tablette dört sekme (4870): İşim, Resim ve ölçü, Sıradaki, Bildirim. Sekmeler hiç eksilmez; içeriği olmayan sekme
// nedenini yazar. Talimat, rota, tür paneli, Özetim ve Analiz İşim'in içinden açılır ve orada İşim seçili kalır.
export interface TelefonSekmesi { id: 'prod' | 'draw' | 'queue' | 'bild'; l: string; simge: SimgeAdi; n: number | null; ad: string }
export function telefonSekmeleri(s: { olcu: number; isler: number; bildirim: number }): TelefonSekmesi[] {
  const sekme = (id: TelefonSekmesi['id'], l: string, simge: SimgeAdi, n: number, birim: string, ad = l): TelefonSekmesi => ({ id, l, simge, n: n || null, ad: n ? `${ad}, ${String(n)} ${birim}` : ad });
  return [
    sekme('prod', 'İşim', 'gauge', 0, ''), sekme('draw', 'Resim', 'ruler', s.olcu, 'ölçü bekliyor', 'Resim ve ölçü'),
    sekme('queue', 'Sıradaki', 'list', s.isler, 'açık iş'), sekme('bild', 'Bildirim', 'bell', s.bildirim, 'bildirim'),
  ];
}
export const gorunumSekmesi = (g: string): TelefonSekmesi['id'] => (g === 'draw' || g === 'queue' || g === 'bild' ? g : 'prod');

// İşin adımları: biten işaretli, Şimdi satırındaki işin adımı açık. Okunamayan bilgi adımı bitmiş göstermez (null).
export interface IsAdimi { id: 'malzeme' | 'hazirlik' | 'ilk' | 'uretim' | 'olcum' | 'gonder'; l: string; simge: SimgeAdi; hal: 'bitti' | 'simdi' | 'sonra'; n: number | null }
const EYLEMIN_ADIMI: Readonly<Partial<Record<GorevEylemi, IsAdimi['id']>>> = {
  malzeme: 'malzeme', madde: 'hazirlik', talimat: 'hazirlik', setup: 'hazirlik', prepnext: 'hazirlik', start: 'uretim', resume: 'uretim', restart: 'uretim', finish: 'uretim',
  tool: 'uretim', ayir: 'olcum', measure: 'olcum', sample: 'olcum',
};
export function isAdimlari(s: {
  durum: string; emirli: boolean; malzeme: 'tamam' | 'eksik' | null; gelen: number | null; hazirlikEksigi: number | null; ilk: 'yok' | 'bekliyor' | 'tamam';
  olcu: number; planli: boolean; cikan: number | null; gonderildi: boolean; eylem: GorevEylemi | null; gonderSirada?: boolean;
}): IsAdimi[] {
  const basladi = isBasladiMi(s.durum), bitti = s.durum === 'done';
  const aday = s.gonderSirada === true ? 'gonder' : s.eylem === null ? null : EYLEMIN_ADIMI[s.eylem] ?? null;
  const gorevAdimi = aday === 'olcum' && s.ilk === 'bekliyor' ? 'ilk' : aday;
  const l: (Omit<IsAdimi, 'hal'> & { tamam: boolean })[] = [];
  if (s.emirli) l.push({ id: 'malzeme', l: 'Malzeme', simge: 'layers', n: s.gelen, tamam: s.malzeme === 'tamam' });
  l.push({ id: 'hazirlik', l: 'Hazırlık', simge: 'wrench', n: s.hazirlikEksigi, tamam: s.hazirlikEksigi === 0 && (basladi || bitti) });
  if (s.ilk !== 'yok') l.push({ id: 'ilk', l: 'İlk parça', simge: 'target', n: null, tamam: s.ilk === 'tamam' });
  l.push({ id: 'uretim', l: 'Üretim', simge: 'gauge', n: null, tamam: bitti });
  if (s.planli) l.push({ id: 'olcum', l: 'Ölçüm', simge: 'ruler', n: s.olcu, tamam: bitti && s.olcu === 0 });
  if (s.emirli) l.push({ id: 'gonder', l: 'Teslim et', simge: 'upload', n: s.cikan, tamam: s.gonderildi });
  const simdiki = l.some((x) => x.id === gorevAdimi) ? gorevAdimi : s.durum === 'running' ? 'uretim' : l.find((x) => !x.tamam)?.id ?? null;
  return l.map(({ tamam, ...x }) => ({ ...x, n: x.n || null, hal: x.id === simdiki ? 'simdi' : tamam ? 'bitti' : 'sonra' }));
}

// Telefondaki ölçü listesi: operatörün ölçtüğü noktalar önce, onların içinde sırası gelenler (kontrol takvimi) önce; kalitenin ölçtüğü
// noktalar salt okunur görünür. Sıra kontrol planı numarasıyla bozulmaz.
export interface OlcuSatiri { b: PlanItem; operator: boolean; sirada: boolean; olcum: Meas | null }
export function olcuSatirlari(plan: readonly PlanItem[], operatorOlcer: readonly number[], siradaki: readonly number[], olcumler: Readonly<Record<string, Meas>>): OlcuSatiri[] {
  const op = new Set(operatorOlcer), sira = new Set(siradaki);
  const derece = (x: OlcuSatiri) => (x.operator ? 0 : 2) + (x.sirada ? 0 : 1);
  return plan
    .map((b) => ({ b, operator: op.has(b.id), sirada: sira.has(b.id), olcum: olcumler[b.id] ?? null }))
    .sort((a, c) => derece(a) - derece(c) || a.b.id - c.b.id);
}

/* ── kalite kararı (onSampleResult) ── */
interface NumuneSonucu { items: number[]; results: Record<string, Meas>; status: string }
export function kararOzeti(rq: NumuneSonucu, plan: readonly PlanItem[]): { kotuMetni: string; olcumler: Record<string, Meas> } {
  const kotu = rq.items.map((id) => ({ id, r: rq.results[id] })).filter((x) => x.r && !x.r.ok);
  const kotuMetni = kotu.map((x) => { const b = plan.find((q) => q.id === x.id); return `${b ? b.nom : `#${x.id}`} = ${x.r!.v}`; }).join(', ');
  const olcumler: Record<string, Meas> = {};
  for (const id of rq.items) if (rq.results[id]) olcumler[id] = { ...rq.results[id]!, ...(rq.status === 'deviation' ? { dev: true } : null) };
  return { kotuMetni, olcumler };
}

// Ölçümün Geri al'ı yalnız o yazımın değiştirdiği ölçüleri döndürür: arada kalitenin ya da başka cihazın yazdığı değer kalır.
export function olcumuGeriAl(simdiki: Record<string, Meas>, once: Record<string, Meas>, yazilan: Record<string, Meas>): { olcumler: Record<string, Meas>; geriAlinan: string[] } {
  const ayni = (a: Meas | undefined, b: Meas | undefined) => a === b || (a !== undefined && b !== undefined && a.v === b.v && a.at === b.at && a.who === b.who && a.dev === b.dev);
  const olcumler = { ...simdiki }, geriAlinan: string[] = [];
  for (const k of new Set([...Object.keys(once), ...Object.keys(yazilan)])) {
    if (ayni(once[k], yazilan[k]) || !ayni(simdiki[k], yazilan[k])) continue;
    if (yazilan[k]) geriAlinan.push(k);
    if (once[k]) olcumler[k] = once[k]; else delete olcumler[k];
  }
  return { olcumler, geriAlinan };
}

/* ── hurda uyarısı (doScrap) ── */
export function hurdaUyarisi(o: Pick<Is, 'good' | 'scrap'>, kurallar: { scrapPct: number; scrapMin: number }, sonHurdalar: readonly number[]): { tur: 'oran'; oran: number } | { tur: 'artis'; adet: number } | null {
  const toplam = o.good + o.scrap + 1;
  const oran = (o.scrap + 1) / toplam * 100;
  if (kurallar.scrapPct > 0 && toplam >= kurallar.scrapMin && oran >= kurallar.scrapPct) return { tur: 'oran', oran };
  const yakin = sonHurdalar.filter((c) => o.good - c <= 20);
  return yakin.length >= 3 ? { tur: 'artis', adet: yakin.length } : null;
}

// Fason nedenleri yalnız fason dönüşündeki GKK adımında geçer; talaşlı işte seçilirse TMI reddeder.
export const hataliNedenleri = (nedenler: readonly ScrapReason[], pkg: Pick<Pkg, 'opType'> | null | undefined): readonly ScrapReason[] =>
  (isTuru(pkg) === 'cnc' ? nedenler.filter((r) => !r.fason) : nedenler);

// 4740: kaliteye ayrılan parça kola geçer ve adımın hedefi o kadar düşer; biten adımın paketi de bu hedefi taşır (4732). Hedeften bir de
// hatalı toplamı düşülürse sayılmamış parça kaybolur; yalnız hedefe daha yansımamış hatalı (paket yenilenene kadar gönderilen) düşülür.
// Bölünmüş işin parçasında hedef plandaki parça adedidir ve hatalıyla düşmez: sunucunun söylediği payda duran hatalı da düşülür (onu
// söylemeyen eski pakette toplam). Toplam bilinmiyorsa null.
export function hedefteDuranHatali(pkg: Pick<Pkg, 'id'> & { tmi?: unknown } | null | undefined, hatali: { sunucu: number | null; gonderilen: number }): number | null {
  if (hatali.sunucu === null) return null;
  if (!BOLUNMUS_IS_PAKETI.test(pkg?.id ?? '')) return hatali.gonderilen;
  return (tmiAdedi(pkg, 'paydaHatali') ?? hatali.sunucu) + hatali.gonderilen;
}
const BOLUNMUS_IS_PAKETI = /^tmi-ie-\d+-p\d+$/;
// 5347: iş Hazırlık'tan geçti mi. Alan gelmediyse (eski kayıt, CORE dışı iş) null: ayar yapıldı da yapılmadı da denmez.
export const ayarYapildi = (pkg: { tmi?: unknown } | null | undefined): boolean | null => {
  const v = (pkg?.tmi as { ayarYapildi?: unknown } | null | undefined)?.ayarYapildi;
  return typeof v === 'boolean' ? v : null;
};
const tmiAdedi = (pkg: { tmi?: unknown } | null | undefined, alan: string): number | null => {
  const v = pkg?.tmi && typeof pkg.tmi === 'object' ? (pkg.tmi as Record<string, unknown>)[alan] : undefined;
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
};
// Hedeften sağlam çıkabilecek adet: sayım, toplu giriş, hedef aşımı ve "hedef doldu" bu sayıya bakar.
export const iyiHedefi = (o: Pick<Is, 'target'>, hedefteHatali: number | null | undefined): number => Math.max(0, o.target - (hedefteHatali ?? 0));
export const iyiHataliYazisi = (iyi: number, hatali: number): string => `${sayi(iyi)} sağlam + ${sayi(hatali)} hatalı`;
// Sayacın altındaki satır. Partisi bilinmeyen hatalı hiçbir partinin kalanından düşmez; operatör kalanın neden fazla göründüğünü bilsin.
export function hataliNotu(g: { iyi: number; hatali: number | null | undefined; hedefDolu: boolean; pkg: { tmi?: unknown } | null | undefined }): string | null {
  const sahipsiz = tmiAdedi(g.pkg, 'sahipsizHatali') ?? 0;
  if (sahipsiz > 0) return `${sayi(sahipsiz)} hatalının partisi belli değil`;
  if (!g.hedefDolu || !g.hatali) return null;
  return g.iyi > 0 ? `${iyiHataliYazisi(g.iyi, g.hatali)} · tamam` : `${sayi(g.hatali)} parçanın hepsi hatalı`;
}

// Hatalı adet adımda henüz sayılmamış adedi aşamaz (TMI kuralı). Hatalı toplamı bilinmiyorsa sınır da bilinmez.
export function hataliUstSiniri(o: Pick<Is, 'target' | 'good'>, hedefteHatali: number | null | undefined): number | null {
  if (hedefteHatali === null || hedefteHatali === undefined) return null;
  return Math.max(0, o.target - o.good - hedefteHatali);
}

// Sonuç belgesi (saveResult): işin tabletteki son durumu paket başına yazılır.
export const sonucBelgesi = (x: Is): Result & { kart: number | null } => ({
  id: x.pkg!.id, no: x.no, rev: x.pkg!.rev, version: x.pkg!.version, state: x.state, good: x.good, scrap: x.scrap, baseGood: x.baseGood ?? 0,
  meas: x.meas || {}, olcuIzleri: x.olcuIzleri || {}, pins: x.pins || [], acks: x.acks || {}, toolsAt: x.toolsAt || {}, sr: x.sr || {}, kart: x.kart ?? null, at: Date.now(),
});

// Toplu ve tek sayımda dokunulmayan iyi parça oranı (DoneOv).
export const kaliteYuzdesi = (o: Pick<Is, 'good' | 'scrap'>): string => (100 * o.good / (o.good + o.scrap || 1)).toFixed(1);

// Bitiş özetinin sayıları. TMI işinde operatör hurda yazmaz, hatalıyı kaliteye ayırır (1034): satır "Hatalı" olur, sayısı sunucunun
// adım toplamıdır ve kalite oranına girer. Toplam bilinmiyorsa (null) sayı da oran da "—" kalır; sıfır uydurulmaz.
export interface OzetSatiri { etiket: string; deger: string; ton?: 'durdu' }
export function bitisOzeti(o: Pick<Is, 'good' | 'scrap'>, hatali: number | null | undefined, sayi: (n: number) => string, kararBekleyen = 0, eksik = 0): OzetSatiri[] {
  // Karar bekleyen sağlam TMI'de henüz sağlam değildir (ilk parça kapısı): iyi parçanın kaçının beklediği aynı satırda söylenir.
  const iyi = { etiket: 'İyi parça', deger: kararBekleyen > 0 ? `${sayi(o.good)} (${sayi(kararBekleyen)} karar bekliyor)` : sayi(o.good) };
  const eksikSatiri: OzetSatiri[] = eksik > 0 ? [{ etiket: 'Eksik', deger: sayi(eksik), ton: 'durdu' }] : [];
  if (hatali === undefined) return [iyi, ...eksikSatiri, { etiket: 'Hurda', deger: String(o.scrap), ton: 'durdu' }, { etiket: 'Kalite', deger: `%${kaliteYuzdesi(o)}` }];
  if (hatali === null) return [iyi, ...eksikSatiri, { etiket: 'Hatalı', deger: '—', ton: 'durdu' }, { etiket: 'Kalite', deger: '—' }];
  return [iyi, ...eksikSatiri, { etiket: 'Hatalı', deger: String(hatali), ton: 'durdu' }, { etiket: 'Kalite', deger: `%${kaliteYuzdesi({ good: o.good, scrap: hatali })}` }];
}


// Ton adı -> ortak arayüzün durum adı (renk data-durum ile seçilir).
const TON_DURUMU: Readonly<Record<Ton, MakineDurumu>> = { run: 'calisiyor', hold: 'durakli', stop: 'durdu', done: 'bitti', hazard: 'ayar', idle: 'sirada' };
export const tonDurumu = (t: Ton): MakineDurumu => TON_DURUMU[t];

// Çağrı ekibinin rengi (temel.ts CALLS): ayarcının eski rengi (cmm) tasarımda yoktur, bekleyen rengiyle çizilir.
const CAGRI_TONU: Readonly<Record<string, Ton>> = { bakim: 'stop', kalite: 'done', malzeme: 'hold', amir: 'hazard', ayarci: 'idle' };
export const cagriTonu = (k: string): Ton => CAGRI_TONU[k] ?? 'idle';
export const CAGRI_ASAMALARI = ['Çağrıldı', 'Alındı', 'Yolda', 'Geldi'] as const;
// sessiz: üstlenen yokken bütün ekibe bildirim açmaz. close: yazı kapanış kaydıyla gider.
export interface HizliYanit { t: string; close?: boolean; sessiz?: boolean }
export const HIZLI_YANITLAR: readonly HizliYanit[] = [
  { t: 'Tamam, bekliyorum', sessiz: true }, { t: 'Acil · makine durdu' }, { t: 'Malzeme / parça getir' }, { t: 'Gerek kalmadı, çözüldü', close: true },
];
export const CAGRI_ILETISI_HALLERI: Readonly<Record<CagriIletisiHali, string>> = {
  gidiyor: 'Gönderiliyor', kuyrukta: 'Bağlantı yok · gelince gönderilir', gitti: 'Gönderildi', gitmedi: 'Gönderilemedi',
};
export const cagriIletisiHaliYaz = <C extends { msgs: CagriIletisi[] }>(c: C | null, cid: string, hal: CagriIletisiHali, neden: string | null = null): C | null =>
  c && c.msgs.some((m) => m.cid === cid) ? { ...c, msgs: c.msgs.map((m) => (m.cid === cid ? { ...m, hal, neden } : m)) } : c;

/* ── vardiya hesabı (shiftCalc): kullanılabilirlik, performans, kalite ── */
export interface VardiyaVerisi { ev: readonly DurumOlayi[]; cn: readonly SayimKaydi[]; sh: AnlikVardiya }
// sureDk: kullanılabilirliğin iki süresi; oran okunmadıysa null.
export type VardiyaHesabi = OeeSonucu & {
  sh: AnlikVardiya; sureDk: { calisma: number; planli: number | null } | null;
  // Planlı sürede bu işlerden çıkması gereken adet, yuvarlanmaz (yüzde OEE ile aynı çıkar); bilinmiyorsa null. cevrimMs: vardiyanın ortalama planlı çevrimi.
  expected: number | null; cevrimMs: number | null;
  // Terminal defterinde bu vardiyada neti olan iş var mı; elle ve SmartES'ten girilen sayım defterde yoktur.
  sayimDefterde: boolean;
  // Oranı sunucu verir (okunmamış olsa da); sunucusuz ön izlemede terminal hesaplar. okunuyor: ilk cevap daha gelmedi.
  sunucudan: boolean; okunuyor: boolean; vardiyasiz: boolean;
};
// Vardiyada yapılan işlerin planlı çevrimi, net iyi adetle ağırlıklı (sunucunun OEE'si de sağlamı kendi işinin çevrimiyle çarpar). İş pakettir:
// aynı emrin iki adımı aynı numarayı taşır. Hatalıya ayrılan sayım eksi satırdır ve çevrim taşımaz: işin çevrimi artı satırlarından, neti
// hepsinden gelir. Neti olan bir işin çevrimi yoksa ortalama da bilinmez.
export function ortalamaPlanliCevrim(cn: readonly SayimKaydi[]): { cevrimMs: number | null; sayimDefterde: boolean } {
  const isler = new Map<string, { net: number; adet: number; sure: number }>();
  for (const x of cn) {
    if (x.kind !== 'good') continue;
    const anahtar = x.pkgId ?? x.orderNo ?? '';
    const i = isler.get(anahtar) ?? { net: 0, adet: 0, sure: 0 };
    i.net += x.delta;
    if (x.delta > 0 && x.planMs) { i.adet += x.delta; i.sure += x.delta * x.planMs; }
    isler.set(anahtar, i);
  }
  const yapilan = [...isler.values()].filter((i) => i.net > 0);
  const sayimDefterde = yapilan.length > 0;
  if (!sayimDefterde || yapilan.some((i) => i.adet === 0)) return { cevrimMs: null, sayimDefterde };
  return { cevrimMs: yapilan.reduce((a, i) => a + i.net * i.sure / i.adet, 0) / yapilan.reduce((a, i) => a + i.net, 0), sayimDefterde };
}
const beklenenAdet = (planliMs: number | null, cevrimMs: number | null): number | null => (planliMs && cevrimMs ? planliMs / cevrimMs : null);
export function vardiyaHesabi(d: VardiyaVerisi, simdi: number, ortam: OeeOrtami): VardiyaHesabi {
  const sh = d.sh;
  const son = Math.max(sh.s + 1, Math.min(simdi, sh.e));
  const c = oeeHesapla({ ev: d.ev, cn: d.cn, from: sh.s, to: son, windows: anlikPencereler(sh) }, ortam);
  const { cevrimMs, sayimDefterde } = ortalamaPlanliCevrim(d.cn);
  return {
    ...c, sh, cevrimMs, sayimDefterde, sunucudan: false, okunuyor: false, vardiyasiz: false, sureDk: { calisma: c.run / 60000, planli: c.planned / 60000 },
    expected: sh.tanimsiz ? null : beklenenAdet(c.planned, cevrimMs),
  };
}
// 5251: oranlar, çalışma ve planlı süre sunucununkidir (OEE sayfasıyla aynı hesap). Cevap yoksa (okunmadı: null, daha gelmedi: undefined) oran da
// beklenen adet de bilinmez; terminalin kendi hesabı yerine geçmez. Durum çizgisi ve duruşlar terminal günlüğünden kalır.
export function sunucuOraniniYaz(h: VardiyaHesabi, o: TerminalOeeCevabi | null | undefined): VardiyaHesabi {
  if (!o) return { ...h, A: null, P: null, Q: null, oee: null, sureDk: null, expected: null, sunucudan: true, okunuyor: o === undefined };
  return {
    ...h, sunucudan: true, vardiyasiz: o.vardiyasiz, A: o.kullanilabilirlik, P: o.performans, Q: o.kalite, oee: o.oee, good: o.saglam, has: h.has || o.saglam !== 0 || o.hurda !== 0,
    // Yapılanla karşılaştırılan beklenen adet de sunucunun planlı süresinden.
    expected: beklenenAdet(o.planliDk === null ? null : o.planliDk * 60000, h.cevrimMs),
    sureDk: { calisma: o.calismaDk, planli: o.planliDk },
  };
}
// Beklenen adedin neden bilinmediği. Neden ekrandaki sayıya uyar: iyi adet sunucudandır, terminalin defterinde olmayan sayımı da içerir.
export function hedefsizlikNedeni(c: VardiyaHesabi): string | null {
  if (c.expected !== null) return null;
  if (c.sh.tanimsiz) return 'Vardiya tanımsız';
  if (c.sureDk === null) return c.okunuyor ? 'Planlı süre okunuyor' : 'Planlı süre okunmadı';
  if (!c.sureDk.planli) return 'Planlı süre yok';
  if (c.good <= 0) return 'Bu vardiyada iyi parça yok';
  return c.sayimDefterde ? 'İşin planlı çevrimi bilinmiyor' : 'Sayımlar terminalden girilmemiş; hedef hesaplanamıyor';
}
// Terminalde yüzde işareti sayının önündedir (%89).
export const yuzde = (v: number | null | undefined): string => yuzdeMetni(v).replace(/^(<?)(\d+)%$/, '$1%$2');

// Vardiya özeti penceresinin sayıları (shiftStats). Ölçüm ve hatalı sayıları bu açılıştaki ekrandan, gerisi vardiyanın kayıtlarındandır.
// 1190: TMI işinde Hatalı girişi hurda sayımına yazılmaz (1188), bu yüzden hatalı adedi ayrı gelir; TMI dışı işte alan yoktur.
export interface VardiyaOzetGirdisi {
  kisi: string; istasyon: string; cevrim: number; olcumUygun: number; olcumRed: number;
  cagriSureleri: readonly number[]; cagriAcik: boolean; nedenAdi: (kod: string) => string; hatali?: number | null; sunucu?: SunucuKalitesi;
}
// Sunucunun kalite oranı (0-1) ve hurda ile kalite reddinin toplamı (okunmadıysa null): kutudaki kalite başlıktakiyle aynıdır. Karar bekleyen
// hatalı orana girmez, yanında yazılır. Alan yoksa (sunucusuz ön izleme) kutu kendi sayılarından hesaplar.
export interface SunucuKalitesi { kalite: number | null; kayip: number | null; kararBekleyen: number | null }
export interface VardiyaOzeti {
  title: string; machine: string; good: number; scrap: number; best: number | string; std: number | string; mOk: number; mNok: number;
  stopMin: number; stops: number; topReason: string | null; calls: number; callAvg: string; headline: string;
  // goal: vardiyanın beklenen adedi; null ise hedefsiz nedenini yazar.
  goal: number | null; hedefsiz: string | null; hatali?: number | null;
  sunucu?: SunucuKalitesi;
}
export function vardiyaOzeti(c: VardiyaHesabi, g: VardiyaOzetGirdisi): VardiyaOzeti {
  const good = c.good;
  const ort = g.cagriSureleri.length ? `${Math.round(g.cagriSureleri.reduce((a, x) => a + x, 0) / g.cagriSureleri.length / 1000)} sn` : '';
  const headline = c.sh.tanimsiz ? 'Vardiya tanımsız; OEE hesaplanmadı.'
    : c.vardiyasiz ? 'Bu makinenin iş merkezine vardiya girilmemiş; OEE hesaplanmaz.'
    : c.sureDk === null ? (c.okunuyor ? 'OEE okunuyor.' : 'OEE okunmadı.')
    : !c.has ? 'Bu vardiyada henüz üretim kaydı yok.'
    : c.oee != null ? `OEE ${yuzde(c.oee)} · kullanılabilirlik ${yuzde(c.A)}, performans ${yuzde(c.P && Math.min(1, c.P))}, kalite ${yuzde(c.Q)}.`
    : c.sureDk.calisma === 0 ? 'Vardiya içinde çalışma kaydı yok; OEE hesaplanmadı.'
    : 'Kayıtlar toplanıyor.';
  return {
    title: `Vardiya özeti · ${g.kisi.split(' ')[0] ?? ''}`, machine: g.istasyon, good, scrap: c.scrap, best: c.best ? Math.round(c.best / 1000) : '—',
    std: g.cevrim || '—', mOk: g.olcumUygun, mNok: g.olcumRed, stopMin: Math.round(c.stopMs / 60000), stops: c.stops,
    topReason: c.topReason ? g.nedenAdi(c.topReason) : null, calls: g.cagriSureleri.length + (g.cagriAcik ? 1 : 0), callAvg: ort,
    goal: c.expected, hedefsiz: hedefsizlikNedeni(c), headline, ...(g.hatali === undefined ? {} : { hatali: g.hatali }), ...(g.sunucu === undefined ? {} : { sunucu: g.sunucu }),
  };
}

// Kadranın yanındaki "kalan süre" (dur(remain * cycle)) ve uzak moddaki kalan süre.
export const kalanSure = (adet: number, cevrimSn: number): string => sure(Math.max(0, adet) * cevrimSn);

export type { GorevEylemi };

// 564 1 b, 600 a: kalite istasyonu terminali yalnız kendisine gönderilen açık numuneleri listeler (eskiden yeniye).
export const kaliteIstasyonuNumuneleri = (liste: readonly KaliteNumunesi[], istasyon: string): KaliteNumunesi[] =>
  liste.filter((r) => r.kaliteIstasyonu === istasyon && (r.status === 'waiting' || r.status === 'measuring')).sort((a, b) => a.at - b.at);

// 564 6 a, 600 a: lot kararının eksiği (sunucu da aynısını denetler). Boş sınıf sayılmamıştır (null), sıfır yazılmaz.
export const LOT_SINIFLARI: readonly LotSinifi[] = ['Kritik', 'Majör', 'Minör'];
export function lotSayisi(metin: string): number | null | 'hata' {
  const t = metin.trim();
  if (t === '') return null;
  return /^\d{1,6}$/.test(t) ? Number(t) : 'hata';
}
export function lotKarariEksigi(karar: LotKarari['karar'], bulunan: Record<LotSinifi, number | null | 'hata'>, not: string): string | null {
  const sayilar = LOT_SINIFLARI.map((s) => bulunan[s]);
  if (sayilar.includes('hata')) return 'Kusurlu sayısı tam sayı olmalı.';
  if (sayilar.every((x) => x === null)) return 'Muayenede bulunan kusurlu sayılarını girin (yoksa 0).';
  if (karar === 'ret' && !sayilar.some((x) => typeof x === 'number' && x > 0)) return 'Red için en az bir kusurlu sayısı girin.';
  if (karar === 'ret' && not.trim() === '') return 'Red için gerekçe yazın.';
  return null;
}
const lotKarariMi = (lk: unknown): lk is LotKarari => {
  if (!lk || typeof lk !== 'object') return false;
  const k = lk as Partial<LotKarari>;
  return (k.karar === 'kabul' || k.karar === 'ret') && !!k.bulunan && typeof k.at === 'number';
};
export function lotKarariOku(sonuc: unknown): LotKarari | null {
  const lk = sonuc && typeof sonuc === 'object' ? (sonuc as { lotKarari?: unknown }).lotKarari : undefined;
  return lotKarariMi(lk) ? lk : null;
}
// 4816: ayıklanıp yeniden sunulan lotun önceki kararları, eskiden yeniye (sunucu yazar).
export function oncekiLotKararlari(sonuc: unknown): LotKarari[] {
  const l = sonuc && typeof sonuc === 'object' ? (sonuc as { oncekiLotKararlari?: unknown }).oncekiLotKararlari : undefined;
  return Array.isArray(l) ? l.filter(lotKarariMi) : [];
}
// Reddedilen lotun yeniden sunulacak adedi ve o adedin planı sunucudan gelir. Paket ekrandaki karardan eskiyse (yenisi yolda) null: eski adetle karar verilmez.
// kabulden (5572): lot kabul edilmiş ama parçası stokta kırmızı kalmıştır; kalkacak, yeniden kabulle bırakılacak adet, engel açık uygunsuzluğun iletisidir.
export interface YenidenSunum { onceki: string; N: number; aql: unknown; kabulden?: { kalkacak: number; engel: string | null } }
export function yenidenSunumOku(pkg: { tmi?: unknown } | null | undefined, kayitli: LotKarari | null): YenidenSunum | null {
  const y = pkg?.tmi && typeof pkg.tmi === 'object' ? (pkg.tmi as { yenidenSunum?: { onceki?: unknown; N?: unknown; aql?: unknown; kabulden?: { kalkacak?: unknown; engel?: unknown } } }).yenidenSunum : undefined;
  if (!y || !kayitli?.kayit || y.onceki !== kayitli.kayit.no || typeof y.N !== 'number') return null;
  const temel = { onceki: kayitli.kayit.no, N: y.N, aql: y.aql };
  if (kayitli.kayit.karar === 'Ret') return temel;
  const k = y.kabulden;
  return k && typeof k.kalkacak === 'number' ? { ...temel, kabulden: { kalkacak: k.kalkacak, engel: typeof k.engel === 'string' ? k.engel : null } } : null;
}

// 4718: kalite istasyonunda sayaç yoktur; adıma sağlam yazılacak adet, işin henüz sağlam ya da hatalı yazılmamış kalanıdır. Sunucunun
// saydığı sağlam (`tmi.saglam`) ekrandakinden büyükse o esastır: aynı adım başka terminalde de sayılmış olabilir.
export function sayilmamisAdet(o: Pick<Is, 'target' | 'good' | 'scrap' | 'pkg'>, hedefteHatali: number | null | undefined): number {
  return Math.max(0, kalanAdet(o.target, acilisIyisi(o.good, o.pkg)) - o.scrap - (hedefteHatali ?? 0));
}
// İşin baştaki adedi: iyi, hatalı ve sayılmamışın tümü. Kaliteye ayrılan parça hedeften düştüyse geri eklenir; düşmediyse zaten içindedir.
export function isinToplamAdedi(o: Pick<Is, 'target'>, hatali: number | null | undefined, hedefteHatali: number | null | undefined): number {
  return o.target + Math.max(0, (hatali ?? 0) - (hedefteHatali ?? 0));
}
// Muayenede bulunup henüz ayrılmamış kusurlu, kabul edilen adedin önerisinden düşer. Bir parça iki sınıfta sayılmış olabilir; öneri değiştirilir.
export function kabulAdediOnerisi(kalan: number, bulunan: Record<LotSinifi, number | null | 'hata'>, ayrilan: number): number {
  const kusurlu = LOT_SINIFLARI.reduce((t, s) => t + (typeof bulunan[s] === 'number' ? bulunan[s] : 0), 0);
  return Math.max(0, kalan - Math.max(0, kusurlu - ayrilan));
}
// Alan boşsa öneri geçerlidir; kalandan fazlası ve sayı olmayan yazılmaz.
export function kabulAdediOku(metin: string, oneri: number, kalan: number): number | 'hata' {
  const n = lotSayisi(metin);
  if (n === null) return oneri;
  return n === 'hata' || n > kalan ? 'hata' : n;
}
// Karar kaydının kimliği yalnız o kararın adedini yazan kayda konur: araya giren başka sayım aynı kimliği alırsa sunucu onu eler, adet kaybolur.
export const sayimKaydiKimligi = (bekleyen: { cid: string; iyi: number } | null, iyi: number): { cid?: string } => (bekleyen?.iyi === iyi ? { cid: bekleyen.cid } : {});
// Kalite istasyonunda hiç parça yazılmadan bitirme: lot kararı verilmiş olsa da adım 0 sağlamla kapanır. Parça ya da hatalı yazıldıysa ayarın kipi geçerlidir.
export const sayimsizBitirme = (kaliteIstasyonu: boolean, iyi: number, hatali: number | null | undefined): boolean => kaliteIstasyonu && iyi === 0 && !hatali;

// Eksik adette bitirme: hedefe varmadan Bitir basılı tutulunca iş sorulmadan "tamamlandı" oluyor, kalan adet sonraki adımda kayıp
// sayılıyordu. Kalan varsa onay istenir; hatalıya ayrılanlar kalana girmez (kaliteye gitti, adımda üretimdir). Talaşlı ve kalite işinde:
// kalite adımında lot kararı parça saymaz, stoğa yalnız kaydedilen parça girer; kabul edilen lotta kayıtsız parça sessiz kayboluyordu (3988).
// Depo ve öteki istasyonların bitişi toplama listesiyle gelir, adet hedefi orada aynı anlamı taşımaz.
const ADET_SORULAN_TURLER: ReadonlySet<OpType> = new Set<OpType>(['cnc', 'kalite']);
export function bitirmeEksigi(o: Pick<Is, 'target' | 'good' | 'pkg'>, hedefteHatali: number | null | undefined): number {
  if (!o.pkg || !ADET_SORULAN_TURLER.has(isTuru(o.pkg))) return 0;
  return Math.max(0, kalanAdet(o.target, o.good) - (hedefteHatali ?? 0));
}

export const tmiIsEmriId = (p: unknown): number | null => {
  const t = p && typeof p === 'object' ? (p as { tmi?: { isEmriId?: unknown } | null }).tmi : null;
  const id = t && typeof t === 'object' ? t.isEmriId : undefined;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
};
export const tmiOpNo = (p: unknown): number | null => {
  const no = (p as { tmi?: { opNo?: unknown } | null } | null | undefined)?.tmi?.opNo;
  return typeof no === 'number' ? no : null;
};
// 4695 (kullanıcı 22.12): eksik adetle bitirilmiş CORE işine devam edilebilir; son adımıyla biten emir de açılır, kapanışı onaylıysa CORE reddeder.
export const eksikBittiMi = (o: Pick<Is, 'state' | 'target' | 'good' | 'pkg'>, hatali: number | null | undefined): boolean =>
  o.state === 'done' && tmiIsEmriId(o.pkg) !== null && bitirmeEksigi(o, hatali) > 0;
// Emri de açılan işin paketi yeni okumaya kadar "bitti" işaretini taşır; işaret kalırsa iş yeniden kapanır.
export const bittiIsaretiniKaldir = (pkg: Is['pkg']): Is['pkg'] => {
  if (!pkg?.tmi || !tmiBitti(pkg as { tmi?: { bitti?: unknown } })) return pkg;
  const tmi = { ...pkg.tmi, bitti: false };
  return { ...pkg, tmi };
};

// Uzak mod üretilen adedi uzaktan okutur; kalite ve depo istasyonunda ekranın işi muayene, toplama, mal kabul ve yüklemedir, dev
// sayaç o işi kapatır. Kendiliğinden açılma yalnız üretim istasyonunda ve yalnız operatörde (2031 a); elle düğme her yerde kalır.
const UZAK_MODSUZ_TURLER: ReadonlySet<OpType> = new Set<OpType>(['kalite', 'depo']);
export function uzakKendiligindenAcilir(d: { onizleme: boolean; rol: string | null | undefined; istasyonTuru: OpType }): boolean {
  return !d.onizleme && d.rol === 'operator' && !UZAK_MODSUZ_TURLER.has(d.istasyonTuru);
}

// Numune kalitedeyken iş sürer; durum bildirimlerde de yazar (yalnız etkin kartta kalınca gözden kaçıyordu). Bekleme
// süresi kartta akar; bildirim metni sabit ve kısadır ki satır her saniye değişmesin, telefonda kesilmesin (kartın başlığıyla aynı).
// 4051: eylemsiz bilgi görevi (numune kalitede, ilk parça kararı bekliyor, ilk parçayı say) bir bildirimdir; "Şimdi" yuvasında değil
// bildirimlerde görünür. Eylemli görev ve istasyonun boş hâli Şimdi'de kalır.
export const bildirimGorevi = (g: { quiet?: boolean; act?: unknown; key?: string } | null | undefined): boolean =>
  !!g && g.quiet === true && !g.act && typeof g.key === 'string';
// 4240 D5: İş ayrıntısı Bildirimler sekmesinin satırları. Planlı duruş ve vardiya notu kendi bandında (geç ve kapat eylemleriyle) yazar,
// tabloda tekrarlanmaz. Emir bekletmesi görev olarak bildirildiyse de "Bekleme" satırı tabloda bir kez vardır (bugünkü Bilgiler gibi).
const PENCEREDE_YAZAN = new Set(['plan', 'devir']);
export function pencereBildirimleri<T extends { anahtar: string }>(liste: readonly T[], bekletmeSatiri: T | null): T[] {
  const bekletmeVar = liste.some((u) => u.anahtar === 'beklet');
  return [...(bekletmeSatiri && !bekletmeVar ? [bekletmeSatiri] : []), ...liste.filter((u) => !PENCEREDE_YAZAN.has(u.anahtar))];
}
export const numuneBildirimi = (o: { pendingReq?: unknown; pendingItems?: readonly unknown[] | null }): string | null =>
  o.pendingReq ? `Numune kalitede · ${String((o.pendingItems ?? []).length)} ölçü` : null;

// 4696: terminalin bildirimleri yerleşimi itmeyen yüzen penceresindedir (YuzenBildirimler). Pencerenin çizilmediği görünümde (önizleme,
// depo işi, uzak mod) işlem iletisi kabuğun köşesinde yüzer.
export function yuzenBildirimVarMi(g: { onizleme: boolean; depo: boolean; uzak: boolean }): boolean {
  return !g.onizleme && !g.depo && !g.uzak;
}
export const YUZEN_BILDIRIM_MS = 8000;
interface YuzenAday { anahtar: string; ton: string; eylem?: { etiket: string }; kapat?: () => void; acilir?: boolean; satirda?: boolean }
// Kimlikte metin yoktur: içindeki sayı değişen uyarı (bekleyen işlem, kalan süre) kapatıldıktan sonra yeniden açılmaz; tonu ağırlaşınca açılır.
export const yuzenKimligi = (is: string, u: YuzenAday): string => `${is}|${u.anahtar}|${u.ton}`;
const GERI_AL = 'Geri al';
// Tek kart görünür (4749): işlemin sonucu (tamam, uyarı, ret; en yenisi önde gelir) eski hatanın arkasında kalmaz; reddin yanında gelen
// bilgi onu örtmez. Süresi olan iletiler, kapatılana kadar duran engelden, engel de uyarıdan öncedir.
// Bilgi (numune sırası gibi) yalnız sayıda ve listededir. geriAlTusta: Geri al tuş sütununda yazıyorsa aynı ileti ayrıca açılmaz.
export function yuzenler<T extends YuzenAday>(liste: readonly T[], g: { is: string; kapatilan: ReadonlySet<string>; geriAlTusta: boolean }): T[] {
  const acik = liste.filter((u) => u.satirda !== true && (u.kapat ? !(g.geriAlTusta && u.eylem?.etiket === GERI_AL) : u.ton !== 'sirada' || u.acilir === true) && !g.kapatilan.has(yuzenKimligi(g.is, u)));
  const oncelik = (u: T): number => (u.kapat && u.ton !== 'sirada' ? 0 : u.kapat ? 1 : u.ton === 'durdu' ? 2 : 3);
  return acik.toSorted((a, b) => oncelik(a) - oncelik(b));
}
// Süresi pencerede sayılan bildirim: engel kapatılana kadar durur, işlem iletisinin süresi kendi kaydındadır.
export const yuzenSureliMi = (u: YuzenAday): boolean => !u.kapat && u.ton !== 'durdu';
// Geri al yalnız son işlemde geçerlidir: art arda sayımda öncekilerin iletisi listeyi ve sayıyı şişirmez. Liste en yenisi öndedir.
export function gecerliIletiler<T extends YuzenAday>(iletiler: readonly T[]): T[] {
  const son = iletiler.findIndex((u) => u.eylem?.etiket === GERI_AL);
  return iletiler.filter((u, i) => u.eylem?.etiket !== GERI_AL || i === son);
}
// Aynı ret art arda gelince (aynı düğmeye yeniden basmak, satır satır red) tek bildirimdir; kapatınca hepsi kapanır. Liste en yenisi öndedir.
export function tekilIletiler<T extends { no: number; ton: string; mesaj: string; eylem?: unknown }>(kayitlar: readonly T[]): { kayit: T; nolar: number[] }[] {
  const gruplar: { kayit: T; nolar: number[] }[] = [];
  for (const k of kayitlar) {
    const g = k.ton === 'hata' && !k.eylem ? gruplar.find((x) => x.kayit.ton === 'hata' && !x.kayit.eylem && x.kayit.mesaj === k.mesaj) : undefined;
    if (g) g.nolar.push(k.no); else gruplar.push({ kayit: k, nolar: [k.no] });
  }
  return gruplar;
}
// Rıhtımdaki sayı: genişte "Geri al" tuş sütunundadır, listede durur ama sayılmaz; yoksa sayı her basışta yanıp söner.
export const bildirimAdedi = (liste: readonly YuzenAday[]): number => liste.filter((u) => u.eylem?.etiket !== GERI_AL).length;
// Sayı rozeti dar bir dairedir; üç hane sığmaz.
export const rozetYazisi = (n: number): string => (n > 99 ? '99+' : String(n));

// 4637 (08:28Z kararı): vardiya hedefi yeni alan değildir; terminal iş başlayınca kalan vardiyadan ve çevrimden hesaplar. Hesap Üretim >
// Günlük hedef ile aynı ortak işlevdir (paylasilan/uretim-hedefi.ts); çevrim dönüşümü yalnız cevrimSuresiSn'de. Paketin cycle'ı parça
// başına saniyedir (birim süre x 60); çok gözlü bağlama pakette yoktur, çevrimde 1 parça sayılır. Başlamamış, boş ya da işlenecek parçası olmayan işte hedef yoktur.
// Sunucuda adımı olmayan işte (bölünmüş işin parçası, emir paketi, yerel iş) ve başlatması daha kuyrukta olanda baş terminalin durum ve
// sayım kaydından çıkar: iş vardiyadan önce başladıysa vardiya başı, değilse vardiyadaki ilk başlama.
interface KayitliIs { at: number; orderNo?: string | null; pkgId?: string | null }
export function vardiyaBasiKayittan(
  k: { ev: readonly (KayitliIs & { state: string })[]; cn: readonly (KayitliIs & { kind: string; delta: number })[] },
  is: { no: string; pkgId: string | null; good: number }, vardiyaBasi: number,
): { at: number; good: number } | null {
  const bunun = (r: KayitliIs) => r.orderNo === is.no && (r.pkgId ?? null) === is.pkgId;
  const ilk = k.ev.reduce<number | null>((a, e) => (bunun(e) && isBasladiMi(e.state) && (a === null || e.at < a) ? e.at : a), null);
  if (ilk === null) return null;
  const at = Math.max(vardiyaBasi, ilk);
  return { at, good: is.good - k.cn.reduce((a, c) => (bunun(c) && c.kind === 'good' && c.at >= at ? a + c.delta : a), 0) };
}
export const sunucuIsEmriId = (pkg: { id: string } | null | undefined): number | null => {
  const m = /^tmi-ie-(\d+)$/.exec(pkg?.id ?? '');
  return m ? Number(m[1]) : null;
};

// Devir notu istasyonundur; istasyonsuz eski not süresi dolana kadar her terminalde, yeri bilinmediği söylenerek görünür.
export interface DevirNotu { note: string; by: string; at: number }
export const devirNotuAnahtari = (istasyon: string): string => `handover:${istasyon}`;
export const ESKI_DEVIR_NOTU = 'handover';
export const DEVIR_NOTU_OMRU_MS = 12 * 3600e3;
export function gosterilecekDevir(kendi: DevirNotu | null | undefined, eski: DevirNotu | null | undefined, simdi: number): (DevirNotu & { yersiz: boolean }) | null {
  const taze = (n: DevirNotu | null | undefined): n is DevirNotu => !!n && simdi - n.at < DEVIR_NOTU_OMRU_MS;
  if (taze(kendi)) return { ...kendi, yersiz: false };
  return taze(eski) ? { ...eski, yersiz: true } : null;
}
export const devirBasligi = (n: { yersiz: boolean }): string => `Önceki vardiyadan not${n.yersiz ? ' (istasyonu bilinmiyor)' : ''}`;

export interface VardiyaHedefiGirdisi {
  vardiya: Pick<AnlikVardiya, 's' | 'e' | 'breaks' | 'tanimsiz' | 'name'>;
  is: Pick<Is, 'state' | 'cycle' | 'target' | 'good' | 'empty'> & { pkg?: Is['pkg'] | undefined; setup?: number | null };
  // Bu işin bu vardiyada başladığı an ve o andaki iyi sayı; kayıttan okunur, bilinmiyorsa null: hedef yazılmaz.
  baslangic: { at: number; good: number } | null;
  an: number;
}
export function vardiyaHedefi(g: VardiyaHedefiGirdisi): UretimHedefi | null {
  if (g.is.empty || !isBasladiMi(g.is.state) || hedefiSifirMi(g.is)) return null;
  const v = g.vardiya;
  const pencereler = v.tanimsiz || v.name === '—' ? [] : [{ baslangic: v.s, bitis: v.e }];
  // Hesaplanabilecek hedefin başı bilinmiyorsa satır yoktur; hesaplanamayanın nedeni (vardiya dışı, çevrim yok) yazılır.
  if (g.baslangic === null && pencereler.length > 0 && g.is.cycle > 0) return null;
  const basAn = g.baslangic === null ? g.an : Math.max(v.s, g.baslangic.at);
  const yapilan = g.baslangic === null ? 0 : Math.max(0, g.is.good - g.baslangic.good);
  const hazirlikta = g.is.state === 'setup';
  return uretimHedefi({
    pencereler, dusulenler: v.breaks.map((b) => ({ baslangic: b.s, bitis: b.e })), baslama: basAn,
    kalanHazirlikDk: hazirlikta ? (g.is.setup ?? null) : 0,
    cevrimSn: cevrimSuresiSn(g.is.cycle > 0 ? g.is.cycle / 60 : null, 1), cevrimdeParca: 1,
    kalanAdet: g.is.target > 0 ? Math.max(0, g.is.target - g.is.good) : null, yapilan, an: g.an,
  });
}
// Hedef satırının metni: "Vardiya hedefi 12 / 42 · 3 geride" (yapılan / hedef; büyük sayaçla karışmasın diye kesirli); hedef yoksa nedeni.
export function vardiyaHedefiMetni(h: UretimHedefi): string {
  if (h.hedef === null) return h.iletisi;
  const plan = h.planaGore === null || h.planaGore === 0 ? '' : h.planaGore > 0 ? ` · ${sayi(h.planaGore)} önde` : ` · ${sayi(-h.planaGore)} geride`;
  return `Vardiya hedefi ${sayi(h.yapilan)} / ${sayi(h.hedef)}${plan}`;
}
// Sayı panelindeki satır. Kayıt okundu ama işin başladığı an bulunamadıysa (başka istasyonda başlamış iş, yedi gündür kaydı olmayan iş)
// satır sessizce kaybolmaz, nedeni yazar. Yeni başlatmanın kaydı daha okunmamış olabilir: ilk saniyelerde neden yazılmaz.
const KAYIT_GECIKMESI_MS = 5000;
export function vardiyaHedefiSatiri(g: VardiyaHedefiGirdisi & { kayitOkundu: boolean; since: number | null }): { metin: string; geride: boolean } | null {
  const h = vardiyaHedefi(g);
  if (h) return { metin: vardiyaHedefiMetni(h), geride: h.hedef !== null && (h.planaGore ?? 0) < 0 };
  if (g.is.empty || !isBasladiMi(g.is.state) || hedefiSifirMi(g.is)) return null;
  if (!g.kayitOkundu || (g.since !== null && g.an - g.since < KAYIT_GECIKMESI_MS)) return null;
  return { metin: 'Hedef yok · başlama kaydı bulunamadı', geride: false };
}
