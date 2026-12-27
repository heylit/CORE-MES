import { useCallback, useEffect, useRef } from 'react';
import { KUYRUK_BITTI_OLAYI, SAYIM_YENIDEN_YAZILDI_OLAYI, tmiBitti } from '../../../../../../arkon/web/src/data/biten-is.ts';
import { kayitIlgili, seyrelt } from '../../../../../../arkon/web/src/data/log-tepki.ts';
import type { ArkonDeposu } from '../veri/depo.ts';
import { coreHali, gercekSonuc, hazirlikDurduMu, sonucAlanlari, sunucuSaglami } from './kurallar.ts';
import type { Is, Pkg, Result } from './tipler.ts';

// Aynı istasyona bağlı öteki cihazın yazdığı sayım ve durum bu ekrana gelir: ekran, sayfa yenilense göreceği değeri gösterir. Bu cihazda
// o işin gitmemiş kaydı varken ekrana dokunulmaz; kayıt gidince okunur.

export const ES_CIHAZ_BEKLEME_MS = 300;
export const ES_CIHAZ_TEKRAR_MS = 1500;

const KAYIT_TURLERI: readonly string[] = ['events', 'counts'];

// İşin sonuç belgesi başka cihazda yazıldı ya da çakışmada birleşti; okunacak işin paketi, ileti bu ekranın işi değilse null.
export function sonucIletisiIsi(m: Readonly<Record<string, unknown>>, paketler: readonly string[]): string | null {
  if ((m['type'] !== '$db' && m['type'] !== '$merged') || m['store'] !== 'results') return null;
  const id = String(m['id']);
  return paketler.includes(id) ? id : null;
}

// Kendi kaydımızın satırı kimliğiyle (cid) gelir; sunucudan gelen bildirim yalnız istasyonu taşır.
export const uzakKayitMi = (tur: string, satir: Readonly<Record<string, unknown>> | null, istasyon: string): boolean =>
  satir?.['cid'] === undefined && kayitIlgili(tur, satir, KAYIT_TURLERI, istasyon);

// İşin bu cihazdan henüz gitmemiş kaydı. Karar bekleyen (reddedilmiş) kaydın adedi ekrandan zaten düşmüştür, beklenmez.
export const gitmemisKayitVar = (kuyruk: readonly { tur: string; satir: Record<string, unknown>; durum: string }[], paket: string): boolean =>
  kuyruk.some((k) => KAYIT_TURLERI.includes(k.tur) && k.satir['pkgId'] === paket && (k.durum === 'bekliyor' || k.durum === 'gonderiliyor'));

// Yenilemedeki kural (`acilisIyisi`): sağlam, sonuç belgesiyle sunucunun saydığından büyük olanıdır. Ölçüm ve iğne belgeden alınmaz:
// değişmeleri kayıt başlatmaz, burada henüz yazılmamış olabilirler. Takım tabanı belgede yoksa ekrandaki kalır.
export function uzakHal(x: Is, belge: Result | null | undefined, p: Pkg | null | undefined): Is {
  const r = p && belge ? gercekSonuc(belge, p) : belge;
  const tmi = (p as { tmi?: object } | null | undefined)?.tmi;
  // Hatalı toplamı ile hedef birlikte gelir: biri eski kalırsa ayrılan parça yeniden "kaldı" görünür.
  const target = x.pkg && tmi !== undefined && typeof p?.target === 'number' ? p.target : x.target;
  const pkg = x.pkg && tmi !== undefined ? ({ ...x.pkg, tmi, target } as Pkg) : x.pkg;
  const saglam = sunucuSaglami(p) ?? 0;
  const hal = coreHali(r, p);
  if (!r) return { ...x, pkg, target, good: Math.max(x.good, saglam), ...(hal === null ? null : { state: hal }), hazirlikDurdu: hazirlikDurduMu(hal ?? x.state, p) } as Is;
  const { state, good, scrap, acks, toolsAt, sr, kart } = sonucAlanlari(r);
  const yeniHal = tmiBitti(pkg as Parameters<typeof tmiBitti>[0]) ? 'done' : hal ?? state;
  return {
    ...x, pkg, target, state: yeniHal, hazirlikDurdu: hazirlikDurduMu(yeniHal, p), good: Math.max(good, saglam), scrap, acks, toolsAt: { ...x.toolsAt, ...toolsAt }, sr,
    ...(kart === (x.kart ?? null) ? null : { kart, kartSistemden: false }),
  } as Is;
}

// "Geri al" yalnız kendi eyleminin değiştirdiğini geri çevirir: arada öteki cihazın saydığı adet ve değiştirdiği durum silinmez.
export function eylemiGeriAl(simdi: readonly Is[], once: readonly Is[], sonra: readonly Is[], anahtar: (x: Is) => string): Is[] {
  const bul = (l: readonly Is[], x: Is) => l.find((y) => anahtar(y) === anahtar(x));
  return simdi.map((x) => {
    const a = bul(once, x) as Record<string, unknown> | undefined;
    const b = bul(sonra, x) as Record<string, unknown> | undefined;
    if (!a || !b || a === b) return x;
    const y: Record<string, unknown> = { ...x };
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (k === 'pkg' || a[k] === b[k]) continue;
      y[k] = k === 'good' || k === 'scrap' ? Math.max(0, Number(y[k]) + Number(a[k]) - Number(b[k])) : a[k];
    }
    return y as unknown as Is;
  });
}

export interface EsCihazGirdisi {
  depo: ArkonDeposu; istasyon: string; kapali: boolean;
  etkin: () => string | null; paketler: () => string[];
  // İşler okunurken gönderilmeyi bekleyen sayımı olanlar; bir kez verilir. Kuyruk boşalınca CORE'un sayısı okunur (4754).
  kuyruktanAcilanlar: () => string[];
  // İşin ekrandaki izi; bu cihazda yazılmayı bekleyen sonucu varsa null.
  iz: (paket: string) => string | null;
  // Okunanı ekrana uygular; okuma sürerken iş bu cihazda değiştiyse false (sonra yeniden okunur).
  uygula: (paket: string, r: Result | null, p: Pkg | null, iz: string) => boolean;
}

// Dönen işlev işi sunucudan yeniden okutur: sunucunun kendisinin değiştirdiği sayı bildirim beklenmeden ekrana gelir.
export function useEsCihaz(girdi: EsCihazGirdisi): (paket: string) => void {
  const okut = useRef<(paket: string) => void>(() => undefined);
  const g = useRef(girdi);
  g.current = girdi;
  const { depo, istasyon, kapali } = girdi;
  useEffect(() => {
    if (kapali) return undefined;
    const kirli = new Set<string>();
    let bekleyen: ReturnType<typeof setTimeout> | null = null;
    let kosuyor = false;
    let bitti = false;
    const kur = (ms: number) => {
      if (bekleyen !== null || kosuyor || bitti) return;
      bekleyen = setTimeout(() => { bekleyen = null; void kos(); }, ms);
    };
    // Bağlantı yokken okuma aynadaki eski sayıyı verir; ekran ona indirilmez, bağlantı gelince okunur.
    const kopuk = () => { const s = depo.status(); return s.mode === 'server' && !s.online; };
    const oku = async (id: string): Promise<boolean> => {
      const iz = g.current.iz(id);
      if (iz === null || kopuk() || gitmemisKayitVar(await depo.Log.bekleyenler(), id)) return false;
      const [r, p] = await Promise.all([depo.DB.get('results', id), depo.DB.get('pkgs', id)]) as [Result | undefined, Pkg | undefined];
      if (!bitti && kopuk()) return false;
      return bitti || g.current.uygula(id, r ?? null, p ?? null, iz);
    };
    const kos = async () => {
      kosuyor = true;
      const isler = [...kirli].filter((id) => g.current.paketler().includes(id));
      kirli.clear();
      // Okunamayan iş bırakılır: sonraki bildirim ya da yenileme yeniden okur.
      for (const id of isler) if (!(await oku(id).catch(() => true))) kirli.add(id);
      kosuyor = false;
      if (kirli.size > 0) kur(ES_CIHAZ_TEKRAR_MS);
    };
    const isaretle = (id: string | null) => { if (id !== null) { kirli.add(id); kur(ES_CIHAZ_BEKLEME_MS); } };
    okut.current = isaretle;
    const birakLog = depo.Log.on((tur, satir) => { if (uzakKayitMi(tur, satir as Record<string, unknown> | null, istasyon)) isaretle(g.current.etkin()); });
    const birakBus = depo.Bus.on((m) => isaretle(sonucIletisiIsi(m as Record<string, unknown>, g.current.paketler())));
    const kuyrukBitti = () => { for (const id of g.current.kuyruktanAcilanlar()) isaretle(id); };
    window.addEventListener(KUYRUK_BITTI_OLAYI, kuyrukBitti);
    return () => { bitti = true; okut.current = () => undefined; birakLog(); birakBus(); window.removeEventListener(KUYRUK_BITTI_OLAYI, kuyrukBitti); if (bekleyen !== null) clearTimeout(bekleyen); };
  }, [depo, istasyon, kapali]);
  return useCallback((paket: string) => { okut.current(paket); }, []);
}

export const STOK_YENILEME_MS = 500;

// İstasyonda sayım ya da durum kaydı sunucuya yazılınca `yenile` çağrılır. Kendi kaydımız ancak sunucu cevabından sonra bildirilir; bağlantı
// yokken bekleyen kayıt kuyruk boşalınca, öteki cihazın kaydı sunucunun iletisiyle gelir. Art arda sayımlar tek okumada toplanır.
export function useKayittanSonra(depo: ArkonDeposu, istasyon: string, kapali: boolean, yenile: () => void): void {
  useEffect(() => {
    if (kapali) return undefined;
    const s = seyrelt(yenile, STOK_YENILEME_MS);
    const birakLog = depo.Log.on((tur, satir) => { if (kayitIlgili(tur, satir as { machine?: unknown } | null, KAYIT_TURLERI, istasyon)) s.tetikle(); });
    window.addEventListener(KUYRUK_BITTI_OLAYI, s.tetikle);
    window.addEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, s.tetikle);
    return () => { birakLog(); window.removeEventListener(KUYRUK_BITTI_OLAYI, s.tetikle); window.removeEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, s.tetikle); s.birak(); };
  }, [depo, istasyon, kapali, yenile]);
}
