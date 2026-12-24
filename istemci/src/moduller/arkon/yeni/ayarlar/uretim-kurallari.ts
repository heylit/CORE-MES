import {
  ELLE_ENGEL_ADI, ETKI_SIKILIGI, TERMINAL_ETKI_KURULUMU, TERMINAL_URETIM_SIRASINDA, elleEngelAyari, type ElleEngeli, type TerminalEtkiAyari,
  type TerminalEtkisi,
} from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { GONDERME_KURULUM, GONDERME_MADDELERI, type GondermeMaddesi, gondermeAyari } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import type { TerminalKuraliSatiri, TerminalKurallariCevabi, TerminalMaddeSatiri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { KILITLI_TERMINAL_KURALLARI, KILITLI_URETIM_SIRASINDA } from './kurallar-terminal.ts';

// 4471 (kullanıcı 14.12): gönderme, başlatma, üretim sırasında ve elle giriş kuralları tek tabloda. Satır kural, sütun aşama; hücre o aşamanın
// ayarıdır (aşamalar ayrı anahtardır, biri değişince öteki değişmez). Geçmeyen aşamada hücre yoktur ("—"). Kilitli hücre yalnız Durdurur
// (4471 D2/D3 dilimleri açar).
export type Asama = 'gonder' | 'baslat' | 'uretim' | 'elle';
export const ASAMALAR: readonly (readonly [Asama, string])[] = [['gonder', 'Gönderirken'], ['baslat', 'Başlatırken'], ['uretim', 'Üretim sırasında'], ['elle', 'Elle girişte']];

export type Hucre =
  | { tur: 'etki'; satir: TerminalKuraliSatiri; deger: TerminalEtkisi; kurulum: TerminalEtkisi; secenekler: readonly TerminalEtkisi[] }
  | { tur: 'madde'; madde: TerminalMaddeSatiri }
  | { tur: 'elle'; satir: TerminalKuraliSatiri; deger: 'durdur' | 'uyar' }
  | { tur: 'kilit'; neden: string };
export interface Kural { kod: string; ad: string; aciklama: string | null; hucre: Partial<Record<Asama, Hucre>> }
export type KuralGrubu = readonly [baslik: string, kurallar: readonly Kural[]];

export const GONDERME_SATIR_ADI: Readonly<Record<GondermeMaddesi, string>> = {
  'gonderme-adim': 'Operasyon adımı yok', 'gonderme-bilgi': 'İş emri bilgisi eksik', 'gonderme-resim': 'Teknik resim yok',
  'gonderme-plan': 'Kontrol planı ya da numune planı yok', 'gonderme-liste': 'Toplama, montaj ya da boya listesi eksik', 'gonderme-seri': 'Seri numarası şablonu eksik',
};
// Terminal satırının elle girişteki karşılığı (aynı kural). Karşılığı olmayan elle engeli kendi satırındadır.
const ELLE_KARSILIGI: Readonly<Partial<Record<TerminalEtkiAyari, ElleEngeli>>> = {
  'uretim-emirleri.terminal-makine-ayrimi': 'makine-ayrimi', 'uretim-emirleri.terminal-atama-disi': 'atama-disi',
  'uretim-emirleri.terminal-kapsam-disi': 'kapsam', 'uretim-emirleri.terminal-yetkinlik': 'yetkinlik', 'uretim-emirleri.terminal-malzeme-yok': 'malzeme-yok',
  'uretim-emirleri.terminal-ilk-parca-bitirme': 'ilk-parca',
};
const MADDE_ELLE: Readonly<Partial<Record<string, ElleEngeli>>> = { cizim: 'cizim' };
const KILIT_ELLE: Readonly<Partial<Record<string, ElleEngeli>>> = { 'SmartES makinesinde elle sayım': 'smartes-makinesi' };
// Kilitli terminal kurallarının aşaması (KILITLI_TERMINAL_KURALLARI yalnız ad ve neden taşır).
const BASLATIRKEN_KILITLI = new Set([
  'Kalite kararı ya da otomatik kontrol adımı', 'Fason adım', 'İstasyonsuz adım', 'SmartES makinesi olan istasyonda makine seçmeden başlatma',
  'Okutulan malzeme kartı yok ya da iptal',
]);
const MADDE_ACIKLAMASI: Readonly<Record<string, string>> = {
  cizim: 'Çizim muaf tutulamaz (121 a).', yayin: 'Yayınlanmamış ya da geri çekilmiş paket.', cnc: 'Program makineye hazır (eski adı CNC kurulumu).',
  'talimat-okundu': '"Okudum, anladım" denmeden.',
};
const KILITLI_MADDE_NEDENI: Readonly<Record<string, string>> = { cizim: 'Yanlış revizyonla üretilir.', yayin: 'Terminal yanlış paketle çalışır.' };

const etkiMi = (d: unknown): d is TerminalEtkisi => d === 'durdur' || d === 'sor' || d === 'gec';
// Okunamayan değer Durdurur sayılır (sunucu da öyle uygular).
export const etkiDegeri = (d: unknown): TerminalEtkisi => (etkiMi(d) ? d : 'durdur');
export const baslikYap = (b: string) => {
  const kisa = b.replace(/^Üretim Terminali: /, '').replace(/^Gönderirken: /, '').replace(/^Operatöre uyarı: /, '');
  return (kisa[0] ?? '').toLocaleUpperCase('tr') + kisa.slice(1);
};
// Kurulumdan gevşek hücre işaretlenir; elle girişte Uyarıyla geç gevşektir.
export function gevsekMi(h: Hucre | undefined): boolean {
  if (!h) return false;
  if (h.tur === 'etki') return ETKI_SIKILIGI[h.deger] < ETKI_SIKILIGI[h.kurulum];
  if (h.tur === 'madde') return ETKI_SIKILIGI[h.madde.etki] < ETKI_SIKILIGI[h.madde.kurulum];
  return h.tur === 'elle' && h.deger === 'uyar';
}

export function kuralMatrisi(c: TerminalKurallariCevabi): KuralGrubu[] {
  const ayar = (a: string) => c.ayarlar.find((x) => x.ayar.anahtar === a);
  const etki = (a: string, kurulum: TerminalEtkisi): Hucre | undefined => {
    const s = ayar(a);
    if (!s) return undefined;
    const secenekler = s.ayar.tur === 'secim' ? s.ayar.secenekler.map((o) => o.deger).filter(etkiMi) : [];
    return { tur: 'etki', satir: s, deger: etkiDegeri(s.ayar.deger), kurulum, secenekler: [...secenekler].sort((x, y) => ETKI_SIKILIGI[x] - ETKI_SIKILIGI[y]) };
  };
  const elle = (k: ElleEngeli): Hucre | undefined => {
    const s = ayar(elleEngelAyari(k));
    return s ? { tur: 'elle', satir: s, deger: s.ayar.deger === 'uyar' ? 'uyar' : 'durdur' } : undefined;
  };
  const kullanilanElle = new Set<ElleEngeli>();
  const elleIle = (k: ElleEngeli | undefined): Partial<Record<Asama, Hucre>> => {
    if (k === undefined) return {};
    const h = elle(k);
    if (!h) return {};
    kullanilanElle.add(k);
    return { elle: h };
  };
  const ayarKurali = (a: TerminalEtkiAyari, asama: 'baslat' | 'uretim'): Kural[] => {
    const h = etki(a, TERMINAL_ETKI_KURULUMU[a]);
    if (!h || h.tur !== 'etki') return [];
    return [{ kod: a, ad: baslikYap(h.satir.ayar.baslik), aciklama: h.satir.ayar.aciklama ?? null, hucre: { [asama]: h, ...elleIle(ELLE_KARSILIGI[a]) } }];
  };
  const gonderme: Kural[] = GONDERME_MADDELERI.flatMap((m) => {
    const h = etki(gondermeAyari(m), GONDERME_KURULUM);
    return h ? [{ kod: m, ad: GONDERME_SATIR_ADI[m], aciklama: h.tur === 'etki' ? h.satir.ayar.aciklama ?? null : null, hucre: { gonder: h } }] : [];
  });
  const hazirlik: Kural[] = c.maddeler.filter((m) => m.kilitli || m.acik).map((m) => ({
    kod: `madde:${m.kod}`, ad: m.ad, aciklama: MADDE_ACIKLAMASI[m.kod] ?? (m.sistem ? null : 'Proje şablonundan özel madde.'),
    hucre: { baslat: m.kilitli ? { tur: 'kilit', neden: KILITLI_MADDE_NEDENI[m.kod] ?? 'Kayıt bozulur.' } : { tur: 'madde', madde: m }, ...elleIle(MADDE_ELLE[m.kod]) },
  }));
  const etkiAyarlari = Object.keys(TERMINAL_ETKI_KURULUMU) as TerminalEtkiAyari[];
  const baslat = etkiAyarlari.filter((a) => !TERMINAL_URETIM_SIRASINDA.includes(a)).flatMap((a) => ayarKurali(a, 'baslat'));
  const baslatKilit: Kural[] = KILITLI_TERMINAL_KURALLARI.filter(([ad]) => BASLATIRKEN_KILITLI.has(ad))
    .map(([ad, neden]) => ({ kod: `kilit:${ad}`, ad, aciklama: null, hucre: { baslat: { tur: 'kilit', neden } } }));
  const uretim = TERMINAL_URETIM_SIRASINDA.flatMap((a) => ayarKurali(a, 'uretim'));
  const uretimKilit: Kural[] = [...KILITLI_URETIM_SIRASINDA, ...KILITLI_TERMINAL_KURALLARI.filter(([ad]) => !BASLATIRKEN_KILITLI.has(ad))]
    .map(([ad, neden]) => ({ kod: `kilit:${ad}`, ad, aciklama: null, hucre: { uretim: { tur: 'kilit', neden }, ...elleIle(KILIT_ELLE[ad]) } }));
  const yalnizElle: Kural[] = (['hazirlik', 'makine-dolu', 'istasyon-dolu', 'cizim', 'ilk-parca', 'smartes-makinesi', 'kapsam', 'yetkinlik', 'atama-disi', 'makine-ayrimi', 'malzeme-yok', 'hammadde-once'] as const)
    .filter((k) => !kullanilanElle.has(k)).flatMap((k) => {
      const h = elle(k);
      return h && h.tur === 'elle' ? [{ kod: `elle:${k}`, ad: ELLE_ENGEL_ADI[k], aciklama: h.satir.ayar.aciklama ?? null, hucre: { elle: h } }] : [];
    });
  return ([
    ['Gönderirken eksik bilgi', gonderme], ['Hazırlık', hazirlik], ['İş, istasyon ve makine', [...baslat, ...baslatKilit]],
    ['Sayım ve bitirme', [...uretim, ...uretimKilit]], ['Yalnız elle girişte', yalnizElle],
  ] as const).filter(([, l]) => l.length > 0);
}
