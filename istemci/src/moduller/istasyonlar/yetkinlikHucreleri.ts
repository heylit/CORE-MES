import type { IstasyonYetkinlikAyrintiGovdesi, Istasyon, Makine, YetkinlikTopluGovdesi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { DuzenSecenegi } from '../../ortak/arayuz/index.ts';
import { DUZEY_SECENEKLERI } from './duzey.ts';
import { hata, type HucreKomutSonucu } from './hucreKurallari.ts';
import type { Yetkinlik } from './kisiSatirlari.ts';
import { topluIstasyon, type TopluDegisiklik } from './topluYetkinlik.ts';

// Yetkinlik hücrelerinin yazma kuralları. Yok, Var (düzeyi girilmemiş) ve 1-5 aynı hücrededir; hiçbiri bitişi ve dayanağı sessizce silmez.
export const YOK = 'yok';
export const VAR = 'var';
export const ISTASYON_SECENEKLERI: readonly DuzenSecenegi[] = [{ deger: YOK, baslik: 'Yok' }, { deger: VAR, baslik: 'Var' }, ...DUZEY_SECENEKLERI];
export const MAKINE_SECENEKLERI: readonly DuzenSecenegi[] = [{ deger: YOK, baslik: 'Yok' }, { deger: VAR, baslik: 'Var' }];
const TOPLU_YOL = '/kisi-yetkinlikleri/toplu';
const toplu = (govde: YetkinlikTopluGovdesi, islendi: () => void): HucreKomutSonucu => ({ tur: 'gonder', yol: TOPLU_YOL, govde, islendi });

export interface YetkinlikKisisi { id: number; ad: string; y: Yetkinlik | undefined }
export const ayrintisi = (y: Yetkinlik | undefined, istasyonId: number) => y?.ayrintilar.find((a) => a.istasyonId === istasyonId);
export const makineyeBakar = (y: Yetkinlik | undefined, makineId: number): boolean => y?.makineIdleri.includes(makineId) ?? false;
export const istasyondaYetkin = (y: Yetkinlik | undefined, istasyonId: number | null): boolean => istasyonId !== null && (y?.istasyonIdleri.includes(istasyonId) ?? false);

// Yetkinliği olmayan hücre boş okunur; "Yok" yalnız kaldırmak için seçilir.
export function istasyonHucresiOku(y: Yetkinlik | undefined, istasyonId: number): string {
  const a = ayrintisi(y, istasyonId);
  return a === undefined ? '' : a.duzey === null ? VAR : String(a.duzey);
}

// `islendi` son toplu değişikliğin geri almasını değiştirir: yeni yazma onu düşürür, kaldırılan yetkinlik ise yerine kendi geri almasını koyar;
// yoksa yanlışlıkla seçilen "Yok" bitişi, dayanağı ve makineleri bir daha bulunamayacak biçimde silerdi.
export function istasyonHucresiKomutu({ kisi, istasyon, makineler, deger, islendi }: {
  kisi: YetkinlikKisisi; istasyon: Istasyon; makineler: readonly Makine[]; deger: string; islendi: (geri: TopluDegisiklik | null) => void;
}): HucreKomutSonucu | null {
  const secilen = deger === YOK ? '' : deger;
  if (secilen === istasyonHucresiOku(kisi.y, istasyon.id)) return null;
  if (secilen !== '' && !ISTASYON_SECENEKLERI.some((x) => x.deger === secilen)) return hata('Yok, Var ya da 1-5 arası düzey seçin.');
  const a = ayrintisi(kisi.y, istasyon.id);
  if (secilen === '') {
    const d = topluIstasyon({ konu: '', satir: false, kisiler: [kisi], istasyonlar: [istasyon], makineler, yetkinlikler: new Map(kisi.y ? [[kisi.id, kisi.y]] : []), yetkin: false });
    return toplu(d.govde, () => { islendi({ ...d, sonuc: `${kisi.ad}: ${istasyon.kod} yetkinliği kaldırıldı.` }); });
  }
  const duzey = secilen === VAR ? null : Number(secilen);
  if (a === undefined) return toplu({ degisiklikler: [{ kisiId: kisi.id, istasyonId: istasyon.id, yetkin: true, duzey }] }, () => { islendi(null); });
  const govde: IstasyonYetkinlikAyrintiGovdesi = { gecerlilikBitis: a.gecerlilikBitis, dayanak: a.dayanak, duzey, surum: a.surum };
  return { tur: 'gonder', yol: `/kisi-yetkinlikleri/${String(kisi.id)}/istasyonlar/${String(istasyon.id)}/ayrinti`, govde, islendi: () => { islendi(null); } };
}

export function makineHucresiKomutu({ kisi, makine, deger, islendi }: { kisi: YetkinlikKisisi; makine: Makine; deger: string; islendi: () => void }): HucreKomutSonucu | null {
  const yetkin = deger !== '' && deger !== YOK;
  if (yetkin === makineyeBakar(kisi.y, makine.id)) return null;
  if (yetkin && !istasyondaYetkin(kisi.y, makine.istasyonId)) return hata('Önce makinenin istasyonunda yetkinlik verin.');
  return toplu({ makineler: [{ kisiId: kisi.id, makineId: makine.id, yetkin }] }, islendi);
}

// Listenin satırı: kişinin bir istasyondaki çalışma ya da bir makinedeki ayar yetkinliği.
export interface YetkinlikSatiri {
  k: string; kisiId: number; ad: string; tur: 'Çalışma' | 'Ayar'; hedefId: number; kod: string; hedef: string;
  duzey: number | null; gozetimle: boolean; bitis: string | null; dayanak: string | null; gecerli: boolean; surum: number;
}

// gg.aa.yyyy; boş süresizdir (null). Takvimde olmayan gün (31.02) ve başka biçim undefined döner.
export function gunCoz(metin: string): string | null | undefined {
  const temiz = metin.trim();
  if (temiz === '') return null;
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(temiz);
  if (m === null) return undefined;
  const iso = `${m[3] ?? ''}-${(m[2] ?? '').padStart(2, '0')}-${(m[1] ?? '').padStart(2, '0')}`;
  const an = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(an.getTime()) && an.toISOString().slice(0, 10) === iso ? iso : undefined;
}

const DAYANAK_SINIRI = 300;
export function listeHucresiKomutu(r: YetkinlikSatiri, sutun: string, ham: string, islendi: () => void): HucreKomutSonucu | null {
  const deger = ham.trim();
  const gonder = (d: { gecerlilikBitis?: string | null; dayanak?: string | null; duzey?: number | null }): HucreKomutSonucu => ({
    tur: 'gonder', islendi, yol: `/kisi-yetkinlikleri/${String(r.kisiId)}/${r.tur === 'Çalışma' ? 'istasyonlar' : 'ayar'}/${String(r.hedefId)}/ayrinti`,
    govde: { gecerlilikBitis: r.bitis, dayanak: r.dayanak, ...(r.tur === 'Çalışma' ? { duzey: r.duzey } : {}), ...d, surum: r.surum },
  });
  if (sutun === 'bitis') {
    const bitis = gunCoz(deger);
    if (bitis === undefined) return hata('Bitişi gg.aa.yyyy yazın (ör. 31.12.2027); süresizse boş bırakın.');
    return bitis === r.bitis ? null : gonder({ gecerlilikBitis: bitis });
  }
  if (sutun === 'dayanak') {
    if (deger.length > DAYANAK_SINIRI) return hata(`Dayanak en çok ${String(DAYANAK_SINIRI)} karakter olabilir.`);
    return deger === (r.dayanak ?? '') ? null : gonder({ dayanak: deger === '' ? null : deger });
  }
  if (deger !== '' && !DUZEY_SECENEKLERI.some((x) => x.deger === deger)) return hata('Düzey 1 ile 5 arasıdır.');
  const duzey = deger === '' ? null : Number(deger);
  return duzey === r.duzey ? null : gonder({ duzey });
}
