// Talebin 1. onayı (Planlama Müdürü) ile 2. onayının sırası ve listede görünen hâli (saf). İkisi de talep onayı defterinden okunur: 1. onay
// gönderim satırının aşamasıdır, bu yüzden 1. onayı verilmiş talep de 2. onay gelene kadar "bekliyor"dur.
import type { TalepOnayAdimi, TalepOnayAdimlari } from '#paylasilan/sozlesme/satin-alma.ts';
import { ILETILER } from './kurallar.ts';

export type OnayAsamasi = 'planlama_bekliyor' | 'planlama';
export type OnaySirasi = 'planlama' | 'onay';
interface Kayit { tur: 'gonder' | 'onay' | 'ret'; onayKaldirma?: 'kaldirma' | 'duzenleme' | null | undefined; asama?: OnayAsamasi | null | undefined }
type KisiliKayit = Kayit & { kisiId: number; kisiAdi: string | null; zaman: string; vekaletenAdi?: string | null | undefined };

// Son gönderim turu: arka arkaya gelen gönderimler (gönderen, 1. onay, çizim eklenince yeniden 1. onay) ve ondan sonraki kararlar.
function sonTur<T extends Kayit>(kayitlar: readonly T[]): { gonderimler: T[]; kararlar: T[] } {
  const l = kayitlar.filter((x) => x.onayKaldirma !== 'duzenleme');
  const son = l.map((x) => x.tur).lastIndexOf('gonder');
  let ilk = son;
  while (ilk > 0 && l[ilk - 1]!.tur === 'gonder') ilk -= 1;
  return son < 0 ? { gonderimler: [], kararlar: l } : { gonderimler: l.slice(ilk, son + 1), kararlar: l.slice(son + 1) };
}

// Talebin şu an beklediği onay; onay beklemiyorsa null.
export function bekleyenOnay(kayitlar: readonly Kayit[]): OnaySirasi | null {
  const { gonderimler, kararlar } = sonTur(kayitlar);
  const son = gonderimler.at(-1);
  return son === undefined || kararlar.length > 0 ? null : son.asama === 'planlama_bekliyor' ? 'planlama' : 'onay';
}

// Yürürlükteki 1. onayın satırı; verilmemişse ya da istenmemişse yok.
export function planlamaOnayi<T extends Kayit>(kayitlar: readonly T[]): T | null {
  const son = sonTur(kayitlar).gonderimler.at(-1);
  return son?.asama === 'planlama' ? son : null;
}

const adim = (hal: TalepOnayAdimi['hal'], k?: KisiliKayit, acan = false): TalepOnayAdimi =>
  ({ hal, kisiAdi: k?.kisiAdi ?? null, zaman: k?.zaman ?? null, vekaletenAdi: k?.vekaletenAdi ?? null, acan });
// Eskiden 1. onay yetkisi olanın kendi gönderiminde 1. onay aynı işlemde yazılırdı; defterin zamanı işlemin başlangıcı olduğundan iki satır aynı
// anı taşır. Düğmeyle verilen onay ayrı işlemdir, anı farklıdır.
const kendiligindenVerildi = (gonderimler: readonly KisiliKayit[]): boolean => {
  const [once, onay] = gonderimler.slice(-2);
  return onay?.asama === 'planlama' && once!.asama === 'planlama_bekliyor' && once!.kisiId === onay.kisiId && once!.zaman === onay.zaman;
};
export function onayAdimlari(kayitlar: readonly KisiliKayit[]): TalepOnayAdimlari | null {
  const { gonderimler, kararlar } = sonTur(kayitlar);
  const gonderim = gonderimler.at(-1);
  if (gonderim === undefined) return null;
  const kaldirma = kararlar.find((x) => x.onayKaldirma === 'kaldirma');
  if (kaldirma !== undefined) return { planlama: adim(gonderim.asama == null ? 'gerekmedi' : 'kaldirildi', kaldirma), onay: adim('kaldirildi', kaldirma) };
  const karar = kararlar[0];
  const planlamaReddi = karar?.tur === 'ret' && karar.asama === 'planlama';
  return {
    planlama: gonderim.asama == null ? adim('gerekmedi')
      : gonderim.asama === 'planlama' ? adim('verildi', gonderim, kendiligindenVerildi(gonderimler))
        : karar === undefined ? adim('bekliyor') : planlamaReddi ? adim('ret', karar) : adim('beklenmedi', karar),
    onay: karar === undefined ? adim(gonderim.asama === 'planlama_bekliyor' ? 'sirada' : 'bekliyor')
      : planlamaReddi ? adim('sirada') : adim(karar.tur === 'onay' ? 'verildi' : 'ret', karar),
  };
}

// Kararın hangi onaya ait olduğu. Aşamasız istek eski sekmedendir: talep 1. onayı bekliyorsa hiçbir onay verilmez.
export function onaySirasiReddi(istenen: OnaySirasi | undefined, bekleyen: OnaySirasi): string | null {
  if (istenen === undefined) return bekleyen === 'planlama' ? ILETILER.planlamaBekliyor : null;
  return istenen === 'planlama' && bekleyen !== 'planlama' ? ILETILER.planlamaSirasi : null;
}
// 2. onay 1. onay beklenmeden yalnız gerekçeyle verilir; ret zaten not ister.
export const beklemedenOnayReddi = (g: { sira: OnaySirasi; bekleyen: OnaySirasi; sonuc: 'onay' | 'ret'; notlar: string }): string | null =>
  (g.sira === 'onay' && g.bekleyen === 'planlama' && g.sonuc === 'onay' && g.notlar === '' ? ILETILER.beklemedenGerekce : null);

// Sahibinin 1. onaydan sonra eklediği çizimi planlama görmemiştir; 1. onayı kendisi verdiyse görmüştür.
export const cizimPlanlamayiGeriAlirMi = (kayitlar: readonly (Kayit & { kisiId: number })[], ekleyenId: number): boolean => {
  const p = planlamaOnayi(kayitlar);
  return p !== null && bekleyenOnay(kayitlar) === 'onay' && p.kisiId !== ekleyenId;
};
// Onaylı talep, planlama onayı istemeyen kategoriden isteyene geçirilirse planlamaya hiç uğramamış olur.
export const kategoriPlanlamayiAtlarMi = (g: { onayli: boolean; planlamaVerildi: boolean; eskiIster: boolean; yeniIster: boolean }): boolean =>
  g.onayli && !g.planlamaVerildi && !g.eskiIster && g.yeniIster;
