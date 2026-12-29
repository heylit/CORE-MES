import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DegerlendirmeCevabi, DegerlendirmeIstegi } from '#paylasilan/sozlesme/planlama.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { bekleyenler, bekleyenListesi, type CalismaKomutu } from '../kayit.ts';
import { kilitKaydiniAl, type BekleyenDegisiklik, type CozulmusPlan, type PlanlamaCalismasi } from '../tipler.ts';
import { duzenleyenOku } from '../ortak/duzenleyen-seridi/DuzenleyenSeridi.tsx';
import { CALISMA_DEGISTI, degerlendirmeHatasi, degerlendirmeIste } from '../siparis/degerlendirme.ts';

// Planı kur (576, eski e-coz coz 'sifir'): motor sunucuda koşar (288 a, ADR 0018), plan değerlendirme ucunun `plan-kur` turuyla; ekran
// sonucu kendi yazma yoluyla çalışmaya alır (geri alınabilir). Kayıtlı planı iyileştirme ve öne alma önizlemelidir (2129-1 b, hamle/).
// Hesap sürerken sayfanın bütün motor düğmeleri tek durumu görür; aynı anda tek hesap.

export const KURULUYOR = 'Plan kuruluyor; bir dakikaya kadar sürebilir.';
export const KAYDEDILEMEDI = 'Çalışma kaydedilemedi; plan kurulmadı. Sayfayı yenileyip yeniden deneyin.';
export const VERI_DEGISTI = 'Plan kurulurken veri değişti; plan alınmadı. Sayfayı yenileyip yeniden kurun.';

let suruyor = false;
const dinleyiciler = new Set<() => void>();
export const koy = (x: boolean): void => { suruyor = x; for (const f of dinleyiciler) f(); };
export const abone = (f: () => void) => { dinleyiciler.add(f); return () => { dinleyiciler.delete(f); }; };
export const hesapSuruyor = (): boolean => suruyor;

// Sunucunun planı çalışmaya alınır (eski coz'un S.plan kaydı). Plan, değişikliğin artırdığı veri sürümüyle güncel sayılır (degistir dataVer'i
// fn'den sonra bir artırır). Plan başka veri sürümünden kurulduysa false: plan bayat olurdu.
export function kurulanPlaniAl(t: PlanlamaCalismasi, plan: Record<string, unknown>, dataVer: number, kim: string, zaman: number): boolean {
  if (dataVer !== t.dataVer) return false;
  const once = t.plan === null ? null : (t.plan.ozet ?? null);
  t.plan = { ...plan, dataVer: t.dataVer + 1, kim, zaman, kaynak: 'sifir', oncekiOzet: once, kapali: t.kapali.slice() } as CozulmusPlan;
  kilitKaydiniAl(t.locks, plan.ops);
  return true;
}

export interface PlanKurmaAyari {
  komut: CalismaKomutu;
  kim: string;
  iste?: (surum: number, istek: Extract<DegerlendirmeIstegi, { tur: 'plan-kur' | 'plan-uygula' }>) => Promise<DegerlendirmeCevabi>;
  simdi?: () => number;
}
// Dönen: hata iletisi; plan alındıysa null (bildirim ve Geri al değişikliğin kendisinden gelir).
export async function planKur(a: PlanKurmaAyari): Promise<string | null> {
  if (suruyor) return null;
  koy(true);
  try {
    const surum = await a.komut.kaydet();
    if (surum === null) return KAYDEDILEMEDI;
    const c = await (a.iste ?? degerlendirmeIste)(surum, { tur: 'plan-kur' });
    if (c.sonuc.tur !== 'plan-kur') return VERI_DEGISTI;
    const { plan } = c.sonuc;
    const ozet = plan.ozet as { wT?: number; late?: number; n?: number } | undefined;
    let alindi = false;
    a.komut.degistir('Plan çözüldü', (t) => (alindi = kurulanPlaniAl(t, plan, c.dataVer, a.kim, (a.simdi ?? Date.now)())), {
      ayrinti: ozet?.wT != null ? `Sıfırdan kur · ağırlıklı gecikme ${ozet.wT.toFixed(1)} sa, geciken ${String(ozet.late ?? 0)}/${String(ozet.n ?? 0)}` : 'Sıfırdan kur',
      planKoru: true,
    });
    return alindi ? null : VERI_DEGISTI;
  } catch (h) {
    return degerlendirmeHatasi(h).metin;
  } finally {
    koy(false);
  }
}

// Bekleyen değişikliği uygula (755 a): sunucu kayıtlı planı taban alıp yalnız seçilen değişikliklerin etkilediği işleri yeniden dizer.
// Uygulananlar bekleyenden düşer; bekleyen kalmazsa plan güncel olur, kalırsa bayat kalır (onaya gönderme kapalı). Planı kur gibi tek hesap.
export const UYGULANACAK_YOK = 'Uygulanacak bekleyen değişiklik yok; sayfayı yenileyin.';
export function uygulananiAl(t: PlanlamaCalismasi, plan: Record<string, unknown>, dataVer: number, idler: readonly string[], kim: string, zaman: number): boolean {
  if (dataVer !== t.dataVer || t.plan === null) return false;
  const sec = new Set(idler);
  const kalan = bekleyenler(t).filter((e) => !sec.has(e.id));
  const once = t.plan.ozet ?? null;
  t.plan = { ...plan, dataVer: kalan.length === 0 ? t.dataVer + 1 : t.plan.dataVer, kim, zaman, kaynak: 'uygula', oncekiOzet: once, kapali: t.kapali.slice() } as CozulmusPlan;
  kilitKaydiniAl(t.locks, plan.ops);
  t.bekleyen = kalan;
  return true;
}
// `liste` atölyenin gördüğü listedir (kayit.ts bekleyenListesi), `idler` seçilenler.
export async function planUygula(a: PlanKurmaAyari & { liste: readonly BekleyenDegisiklik[]; idler: readonly string[]; komutunDevami?: boolean; surumOku?: () => Promise<number | null> }): Promise<string | null> {
  if (suruyor) return null;
  const secilen = a.liste.filter((e) => a.idler.includes(e.id));
  if (secilen.length === 0) return UYGULANACAK_YOK;
  const tum = [...new Set(secilen.flatMap((e) => e.isler))];
  const isler = tum.length === 0 || tum.includes('*') ? ['*'] : tum;
  koy(true);
  try {
    const surum = await a.komut.kaydet();
    if (surum === null) return KAYDEDILEMEDI;
    const cv = await (a.iste ?? degerlendirmeIste)(surum, { tur: 'plan-uygula', isler });
    if (cv.sonuc.tur !== 'plan-uygula') return VERI_DEGISTI;
    // Hesap sürerken ortak kayıt ilerlediyse sonuç yazılamaz: çalışmaya alınmadan önce bakılır ki ekranda işlenmiş gibi görünüp düşmesin.
    const guncel = await a.surumOku?.() ?? null;
    if (guncel !== null && guncel !== surum) return CALISMA_DEGISTI;
    const { plan } = cv.sonuc;
    let alindi = false;
    const n = secilen.length;
    a.komut.degistir(n > 1 ? `${String(n)} bekleyen değişiklik uygulandı` : 'Bekleyen değişiklik uygulandı',
      (t) => (alindi = uygulananiAl(t, plan, cv.dataVer, secilen.map((e) => e.id), a.kim, (a.simdi ?? Date.now)())), { ayrinti: isler.includes('*') ? 'Bütün işler' : isler.join(', '), planKoru: true, ...(a.komutunDevami ? { komutunDevami: true } : {}) });
    if (alindi) {
      a.komut.uygulananlariBildir?.(secilen.map((e) => e.id));
      // Olağan bekleme (2 sn) başka bir yazmanın araya girmesine yer açardı.
      if (a.surumOku) void a.komut.kaydet();
    }
    return alindi ? null : VERI_DEGISTI;
  } catch (h) {
    return degerlendirmeHatasi(h).metin;
  } finally {
    koy(false);
  }
}

// Düğmelerin yüzü: yazamayan ya da çalışması olmayan için null (düğme yerinde pasif kalır).
export interface PlanKurucu { kur: () => void; suruyor: boolean }
// uyar hatayı, tamam başarıyı söyler: çağıran ikisini kendi tonuyla bağlar (hata kırmızı, başarı bilgi). tamam verilmezse başarı söylenmez.
export function usePlanKur(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'calisma' | 'depo'>, uyar: (ileti: string) => void, tamam?: (ileti: string) => void): PlanKurucu | null {
  const s = useSyncExternalStore(abone, () => suruyor);
  const { komut, calisma } = o; const kim = o.depo.ben?.kisi.ad ?? '';
  const kur = useCallback(() => {
    if (!komut) return;
    const calisti = !suruyor;
    void planKur({ komut, kim }).then((h) => { if (h) uyar(h); else if (calisti) tamam?.('Plan kuruldu.'); });
  }, [komut, kim, uyar, tamam]);
  return komut && calisma && o.yetki.planYaz ? { kur, suruyor: s } : null;
}

// Atölyenin bekleyen değişiklik düğmeleri: uygula sunucuda, reddet çalışmada. Yazamayan için null.
export interface BekleyenKarari { uygula: (liste: readonly BekleyenDegisiklik[], idler: readonly string[]) => void; reddet: (idler: readonly string[], gerekce: string) => boolean; suruyor: boolean }
export function useBekleyenKarari(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'calisma' | 'depo'>, uyar: (ileti: string) => void): BekleyenKarari | null {
  const s = useSyncExternalStore(abone, () => suruyor);
  const { komut, calisma } = o; const kim = o.depo.ben?.kisi.ad ?? '';
  const uygula = useCallback((liste: readonly BekleyenDegisiklik[], idler: readonly string[]) => {
    if (!komut) return;
    void planUygula({ komut, kim, liste, idler }).then((h) => { if (h) uyar(h); });
  }, [komut, kim, uyar]);
  const reddet = useCallback((idler: readonly string[], gerekce: string) => (komut?.bekleyeniReddet ? komut.bekleyeniReddet(idler, gerekce) === null : false), [komut]);
  return komut && calisma && o.yetki.planYaz ? { uygula, reddet, suruyor: s } : null;
}

// 1786 (PLN-2): plan varken açılan emir ve öteki değişiklikler bekleyen olur; plan çubuğu hepsini tek düğmeyle uygular (önceden tek yol
// Onay sekmesindeki satırdı). Uygula sunucuda yalnız etkilenen işleri yeniden dizer; elle kararlar korunur. Plan güncelse ya da kişi
// yazamıyorsa null.
// `komutunDevami`: sunucu komutundan sonra kendiliğinden uygulama; komutla tek geri alma adımıdır.
// `not`: hata olmayan bilgi. İşlenecek bir şey kalmadıysa buraya yazılır (tamam verilseydi çağıran bunu geri alınabilir bir güncelleme
// sayardı); başarıyı söylemeyen çağıranda yeniden okunduğu da buraya yazılır.
export interface BekleyenUygulayici { uygula: (komutunDevami?: boolean) => void; suruyor: boolean; say: number }
export const YENIDEN_OKUNDU = 'Sayfa açıkken emir ya da plan değişmişti; plan önce yeniden okundu.';
export const ISLENECEK_KALMADI = 'Sayfa açıkken plan değişmişti; yeniden okundu, işlenecek değişiklik kalmamış.';
export const YENIDEN_OKUMA_MS = 30_000;
// 5562: hesap, sayfanın okuduğu veri eskidiği için alınmadıysa kişi sayfayı elle yenilemek zorunda kalmaz. Kaydedilmemiş değişiklik varken
// kendiliğinden yenilenmez: ezilecek ya da kaybolacak bir şey olabilir.
export function kendiYenilenir(ileti: string, komut: Pick<CalismaKomutu, 'bekleyenVar' | 'kayipsizDurdu'>): boolean {
  if (ileti === KAYDEDILEMEDI) return komut.kayipsizDurdu === true;
  return (ileti === VERI_DEGISTI || ileti === CALISMA_DEGISTI) && komut.bekleyenVar !== true;
}
const surumOku = (): Promise<number | null> => duzenleyenOku().then((c) => c?.surum ?? null);
export function useBekleyenUygula(o: Pick<PlanlamaEkranOzellikleri, 'komut' | 'yetki' | 'calisma' | 'depo'> & Partial<Pick<PlanlamaEkranOzellikleri, 'yenile'>>, uyar: (ileti: string) => void, tamam?: (ileti: string) => void, not?: (ileti: string) => void): BekleyenUygulayici | null {
  const s = useSyncExternalStore(abone, () => suruyor);
  const { komut, calisma, yenile } = o; const kim = o.depo.ben?.kisi.ad ?? '';
  const liste = useMemo(() => (calisma && calisma.plan !== null && calisma.plan.dataVer !== calisma.dataVer ? bekleyenListesi(calisma) : []), [calisma]);
  // Yeniden okunmayı bekleyen tek yineleme: yeni okuma yeni yazıcı kurar, hesap onunla bir kez daha istenir.
  const yineleme = useRef<{ komut: CalismaKomutu; devam: boolean; ileti: string } | null>(null);
  const [okunuyor, setOkunuyor] = useState(false);
  const calistir = useCallback((devam: boolean, yinelenen: boolean) => {
    if (!komut) return;
    // Bitince sonuç söylenir: düğme çalışırken döner, biter bitmez kişi neyin işlendiğini görür. Zaten süren uygulama ikinci kez söylenmez.
    const calisti = !suruyor, n = liste.length;
    void planUygula({ komut, kim, liste, idler: liste.map((e) => e.id), surumOku, ...(devam ? { komutunDevami: true } : {}) }).then((h) => {
      if (h !== null) {
        if (yinelenen || !yenile || !kendiYenilenir(h, komut)) { uyar(h); return; }
        yineleme.current = { komut, devam, ileti: h };
        setOkunuyor(true);
        yenile();
        return;
      }
      if (!calisti) return;
      const ileti = n > 1 ? `${String(n)} veri değişikliği plana işlendi.` : 'Veri değişikliği plana işlendi.';
      if (yinelenen) (tamam ?? not ?? uyar)(`${ileti} ${YENIDEN_OKUNDU}`); else tamam?.(ileti);
    });
  }, [komut, kim, liste, yenile, uyar, tamam, not]);
  useEffect(() => {
    const b = yineleme.current;
    if (b === null || !komut || komut === b.komut) return undefined;
    // Başka sayfa satırı yeni yazıcıya bu etkiden sonra eklenir (PlanlamaYeni); hesap onu da kapsasın diye bir tur beklenir.
    const z = setTimeout(() => {
      yineleme.current = null; setOkunuyor(false);
      if (liste.length === 0) (not ?? uyar)(ISLENECEK_KALMADI); else calistir(b.devam, true);
    }, 0);
    return () => { clearTimeout(z); };
  }, [komut, liste, calistir, uyar, not]);
  // Yeniden okuma sessizdir, düşerse haber vermez: düğme dönmede kalmasın.
  useEffect(() => {
    if (!okunuyor) return undefined;
    const z = setTimeout(() => { const b = yineleme.current; yineleme.current = null; setOkunuyor(false); if (b) uyar(b.ileti); }, YENIDEN_OKUMA_MS);
    return () => { clearTimeout(z); };
  }, [okunuyor, uyar]);
  const uygula = useCallback((komutunDevami?: boolean) => {
    if (liste.length > 0 && yineleme.current === null) calistir(komutunDevami === true, false);
  }, [liste, calistir]);
  return komut && calisma && o.yetki.planYaz && liste.length > 0 ? { uygula, suruyor: s || okunuyor, say: liste.length } : null;
}

// Testler için: modüldeki durumu boşaltır.
export function planKurSifirla(): void { koy(false); }
