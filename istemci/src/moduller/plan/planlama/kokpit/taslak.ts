import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DegerlendirmeCevabi, DegerlendirmeIstegi, TaslakCevabi, TaslakKomutu,
} from '#paylasilan/sozlesme/planlama.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { calismaOku } from '../durum.ts';
import { bekleyenListesi } from '../kayit.ts';
import { degerlendirmeBekle } from '../siparis/degerlendirme.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { YazmaSirasi, type Hareket, type SiraDurumu, type SiraSonu, type Zamanlayici } from './yazma-sirasi.ts';
import { AYAR_ALANLARI, GENEL_KISITLAR, KAYNAK_KISITLARI, KIP_ANAHTARI, alanDegeri, ayarTaslagi, type AyarTaslagi } from '../ayarlar/alanlar.ts';

// Kişinin taslağı (3282 1d-2b). Kokpit'te planlayanın kararları (taşı, plana al, ayar, emrin yönü) sunucudaki taslağa komut olarak yazılır;
// ortak çalışma "Canlıya al" ya da "Onaya gönder"e kadar değişmez, başkasının yazması taslağı bozmaz. Komuttan sonra plan taslağın görünümünde yeniden dizilir
// (değerlendirme sunucuda, sonuç yalnız sunucudan taslağa yazılır). Görünüm her okumada güncel ortak çalışmaya komutlar oynatılarak kurulur.

export interface TaslakUcu {
  get: <T>(yol: string) => Promise<T>;
  post: <T>(yol: string, govde: unknown) => Promise<T>;
  bekle: (is: string, sureSn?: number) => Promise<DegerlendirmeCevabi>;
}
const UC: TaslakUcu = {
  get: (yol) => api.get(yol),
  post: (yol, govde) => tekrarKorumaliGonder((d) => api.post(yol, govde, d)),
  bekle: (is, sureSn) => degerlendirmeBekle(is, undefined, sureSn),
};
const YOL = '/plan/taslagim';

export type TaslakSatiri = NonNullable<TaslakCevabi['taslak']>['satirlar'][number];
export const dizmeMi = (s: TaslakSatiri): boolean => s.komut.tur === 'diz';

// Panelin taslağından ayar komutu: yalnız değişen alanlar ve kısıtlar; değişen yoksa null.
export function ayarKomutu(c: PlanlamaCalismasi, t: AyarTaslagi, ayrinti: string): TaslakKomutu | null {
  const simdi = ayarTaslagi(c);
  const w: Record<string, unknown> = {}, param: Record<string, unknown> = {}, ayarlar: Record<string, unknown> = {};
  for (const a of AYAR_ALANLARI) {
    const v = alanDegeri(t, a);
    if (v !== null && v !== alanDegeri(simdi, a)) (a.yer === 'w' ? w : a.yer === 'param' ? param : ayarlar)[a.k] = v;
  }
  const ac = GENEL_KISITLAR.filter((k) => t.acik[k] === true && simdi.acik[k] === false);
  const kapat = GENEL_KISITLAR.filter((k) => t.acik[k] === false && simdi.acik[k] === true);
  // 3652: yalnız değişen türün kipi gider; sunucu eski aparat ve kalibrasyon bitlerini kipe çevirip listeden düşer.
  const kisitKipi = Object.fromEntries(KAYNAK_KISITLARI.filter((k) => t.kip[k] !== simdi.kip[k]).map((k) => [KIP_ANAHTARI[k], t.kip[k]]));
  if (Object.keys(w).length + Object.keys(param).length + Object.keys(ayarlar).length + ac.length + kapat.length + Object.keys(kisitKipi).length === 0) return null;
  return { tur: 'ayar', ayar: { w, param, ...(Object.keys(ayarlar).length > 0 ? { ayarlar } : {}), ac, kapat, ...(Object.keys(kisitKipi).length > 0 ? { kisitKipi } : {}) }, ayrinti } as TaslakKomutu;
}

// Dizmenin işleri: görünümdeki bekleyenlerin işleri; biri bütün planı etkiliyorsa '*'. Bekleyen yoksa dizilecek bir şey yoktur.
export function dizmeIsleri(c: PlanlamaCalismasi | null): string[] {
  if (c === null || c.plan === null) return [];
  const l = bekleyenListesi(c).flatMap((b) => b.isler);
  return l.length === 0 ? [] : l.includes('*') ? ['*'] : [...new Set(l)];
}

// Taslağın kişiye okunan özeti: kişinin kendi değişiklikleri (dizmeler sayılmaz), artık uygulanamayanlar, uyarısı olanlar (Uygula'yı
// durdurmaz: taşınan iş bu arada sahada başladı gibi) ve bayat dizme.
export function taslakOzeti(t: TaslakCevabi['taslak']): { n: number; bozuk: { ne: string; hata: string }[]; uyarilar: string[]; bayat: boolean } {
  const l = t?.satirlar ?? [];
  const bozuk = l.filter((s) => !dizmeMi(s) && s.hata !== null).map((s) => ({ ne: s.ne, hata: s.hata! }));
  const son = [...l].reverse().find(dizmeMi);
  return { n: l.filter((s) => !dizmeMi(s)).length, bozuk, uyarilar: [...new Set(l.flatMap((s) => (s.hata === null && s.uyari !== undefined ? [s.uyari] : [])))], bayat: son !== undefined && son.hata !== null };
}

export interface TaslakYazici {
  cevap: TaslakCevabi | null;
  // Sürüyor: komut yazılıyor, plan diziliyor ya da okla taşıma bekletiliyor; düğmeler bekler. Taşıma, Geri al ve İleri beklemez (sıraya girer).
  mesgul: boolean;
  diziliyor: boolean;
  hata: string | null;
  // yazilinca: komutun yazıldığı cevap, dizmeden önce (neyin yapıldığı ve yapılmadığı oradan okunur).
  yaz: (k: TaslakKomutu, dizme?: boolean, yazilinca?: (r: TaslakCevabi) => void) => Promise<boolean>;
  // 5518: hemen taşıma. Komut beklemeden yazılır, iş saati gelene kadar yeni yerinde çizilir; sonucu ve reddi şerit yazar.
  tasi: (h: Hareket) => Promise<boolean>;
  // Okla taşıma: son basıştan sonra tek komut; liste boşsa bekleyen düşer.
  beklet: (anahtar: string, l: readonly Hareket[], basili?: () => boolean) => void;
  bekletileniGonder: () => void;
  sira: Pick<SiraDurumu, 'hareketler' | 'bekletilen' | 'gonderilmemis' | 'geriAliniyor' | 'ileriAliniyor' | 'hesapBasi' | 'hesapHatasi'> & { son: SiraSonu | null };
  sonKapat: () => void;
  diz: () => Promise<boolean>;
  dizIsler: (isler: readonly string[]) => Promise<boolean>;
  degerlendir: (istek: DegerlendirmeIstegi) => Promise<{ is: string; cevap: DegerlendirmeCevabi }>;
  dizmeyiYaz: (is: string) => Promise<boolean>;
  // ileriye: geri alınan değişiklik İleri ile yeniden yapılabilsin (kişinin Geri'si); etki önizlemesinin ve turun geri alması saklanmaz.
  geriAl: (dizme?: boolean, ileriye?: boolean) => Promise<boolean>;
  // İleri (3365): son geri alınan değişikliği taslağa yeniden yazar. Yeni değişiklik, Değişiklikleri sil ve seçim ileri listesini boşaltır.
  ileriAl: () => Promise<boolean>;
  ileriAdim: number;
  vazgec: () => Promise<boolean>;
  // Araya giren değişikliğin seçimini taslağa yazar ve planı yeniden dizer; ortak plan değişmez.
  secimYaz: (secimler: Record<string, 'benim' | 'onun'>, calismaSurumu: number) => Promise<boolean>;
  yenile: () => void;
}

const SAAT: Zamanlayici = { simdi: () => Date.now(), sonra: (ms, f) => { const t = setTimeout(f, ms); return () => { clearTimeout(t); }; } };

// Kokpit'in taslağı. yazabilir değilse taslak okunmaz (uçlar plan.yaz ister). Hatalar bildir'e gider, düğme false döner.
// ortak: taslak yokken sayfada görünen çalışma.
export function useTaslak(yazabilir: boolean, bildir: (ileti: string) => void, u: TaslakUcu = UC, ortak: PlanlamaCalismasi | null = null): TaslakYazici {
  const bildirRef = useRef(bildir);
  bildirRef.current = bildir;
  const ortakRef = useRef(ortak);
  ortakRef.current = ortak;
  const [s] = useState(() => {
    const degerlendir = async (istek: DegerlendirmeIstegi, surum: number | null) => {
      if (surum === null) throw new Error('Taslak yok.');
      const { is, sureSn } = await u.post<{ is: string; sureSn?: number }>(`${YOL}/degerlendirme`, { taslakSurumu: surum, istek });
      return { is, cevap: await u.bekle(is, sureSn) };
    };
    let duy: (d: SiraDurumu) => void = () => undefined;
    const sira = new YazmaSirasi({
      oku: () => u.get(YOL),
      komut: (k, surum, rota) => u.post(`${YOL}/komut`, { taslakSurumu: surum, komut: k, ...(rota === undefined ? {} : { gorulenRota: rota }) }),
      geriAl: (surum) => u.post(`${YOL}/geri-al`, { taslakSurumu: surum }),
      hesapla: (isler, surum) => degerlendir({ tur: 'plan-uygula', isler: [...isler] }, surum),
      diz: (is, surum) => u.post(`${YOL}/diz`, { taslakSurumu: surum, is }),
      bekleyen: (c) => dizmeIsleri(calismaOku(c?.calisma ?? null)),
      ortak: () => ortakRef.current,
    }, SAAT, (ileti) => { bildirRef.current(ileti); }, (d) => { duy(d); });
    // Yazıcı durumdan bağımsızdır: etkiler ve geri çağrılar her cevapta yeniden kurulmaz.
    const isler = {
      yaz: (k: TaslakKomutu, dizme = true, yazilinca?: (r: TaslakCevabi) => void) => sira.yaz(k, dizme, yazilinca ?? null),
      tasi: (h: Hareket) => sira.yaz(h.komut, true, null, h),
      beklet: (anahtar: string, l: readonly Hareket[], basili?: () => boolean) => { sira.beklet(anahtar, l, basili); },
      bekletileniGonder: () => { sira.bekletileniGonder(); },
      sonKapat: () => { sira.sonKapat(); },
      diz: () => sira.diz(),
      dizIsler: (l: readonly string[]) => (l.length === 0 ? Promise.resolve(true) : sira.diz(l)),
      degerlendir: (istek: DegerlendirmeIstegi) => degerlendir(istek, sira.surum()),
      dizmeyiYaz: (is: string) => sira.istek((surum) => u.post(`${YOL}/diz`, { taslakSurumu: surum, is }), 'Planlanamadı', false, 'kalsin'),
      geriAl: (dizme = true, ileriye = true) => sira.geriAl(dizme, ileriye),
      ileriAl: () => sira.ileriAl(),
      vazgec: () => sira.istek((surum) => u.post(`${YOL}/vazgec`, { taslakSurumu: surum }), 'Değişikliklerden vazgeçilemedi', false),
      // Araya giren değişikliğin seçimini taslağa yazar ve planı yeniden dizer; ortak plan değişmez.
      secimYaz: (secimler: Record<string, 'benim' | 'onun'>, calismaSurumu: number) => sira.istek((surum) => u.post(`${YOL}/secim`, { taslakSurumu: surum, calismaSurumu, secimler }), 'Seçiminiz yazılamadı', true),
      yenile: () => { void sira.yenile(); },
    };
    return { sira, isler, dinle: (f: (d: SiraDurumu) => void) => { duy = f; } };
  });
  const [d, setD] = useState(() => s.sira.durum());
  useEffect(() => {
    s.dinle(setD); s.sira.ac();
    // Sekme kapanırken okla bekletilen taşıma beklenmeden gönderilir.
    const git = (): void => { s.sira.bekletileniGonder(); };
    window.addEventListener('pagehide', git); window.addEventListener('blur', git);
    return () => { window.removeEventListener('pagehide', git); window.removeEventListener('blur', git); s.sira.kapat(); };
  }, [s]);
  useEffect(() => { if (yazabilir) void s.sira.yenile(); }, [yazabilir, s]);
  return useMemo(() => ({
    ...s.isler, cevap: d.cevap, hata: d.hata, mesgul: d.yaziliyor || d.hesapBasi !== null || d.bekletilen.length > 0, diziliyor: d.hesapBasi !== null, ileriAdim: d.ileriAdim,
    sira: { hareketler: d.hareketler, bekletilen: d.bekletilen, gonderilmemis: d.gonderilmemis, geriAliniyor: d.geriAliniyor, ileriAliniyor: d.ileriAliniyor, hesapBasi: d.hesapBasi, hesapHatasi: d.hesapHatasi, son: d.son },
  }), [s, d]);
}

// Son n değişikliği sırayla geri alır; plan yalnız sonuncudan sonra yeniden dizilir. Biri geri alınamazsa durur.
export async function sonDegisiklikleriGeriAl(t: Pick<TaslakYazici, 'geriAl'>, n: number): Promise<boolean> {
  for (let i = 0; i < n; i++) if (!(await t.geriAl(i === n - 1, false))) return false;
  return true;
}
