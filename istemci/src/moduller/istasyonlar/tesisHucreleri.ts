import type { KapasiteKaynagi, MakineDurumu } from '#paylasilan/sozlesme/istasyonlar.ts';
import { sayiCoz, type DuzenSecenegi, type DuzenSutunu } from '../../ortak/arayuz/index.ts';
import { KAPASITE_KAYNAGI_SECENEKLERI, MAKINE_DURUM_SECENEKLERI } from './etiketler.ts';
import { istasyonGovdesi, makineGovdesi, operatorSecenekleri } from './tesis.ts';
import { ALINAMADI, GIRILMEMIS, istasyonBasligi, merkezBasligi, type IstasyonSatiri, type MakineSatiri, type TesisSatiri } from './tesisSatirlari.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

// Tesis tablosunun hücre yazma kuralları: hangi hücre kime açık, yazılan değer hangi komuta döner, geçersiz değerde ne denir.
export interface TesisYetkisi { istasyon: boolean; merkez: boolean; makine: boolean; makineDurumu: boolean }

// Seçim hücresi yazılanı seçeneğin değeriyle de eşler; çıplak kimlik verilirse "5" yazan 5 numaralı kaydı seçmiş olurdu.
const kimlikDegeri = (id: number) => `kimlik-${String(id)}`;
const kimligi = (deger: string): number | null => (/^kimlik-\d+$/.test(deger) ? Number(deger.slice(7)) : null);
const SECILMEDI = 'girilmemis';
const AKTIFLIK: readonly DuzenSecenegi[] = [{ deger: 'aktif', baslik: 'Aktif' }, { deger: 'pasif', baslik: 'Pasif' }];

// Aynı adı taşıyan iki kayıt listede ayrılmazsa yazılan ad hep ilkini seçer.
const ayrik = (l: readonly { id: number; ad: string }[]): DuzenSecenegi[] => {
  const sayi = new Map<string, number>();
  for (const x of l) sayi.set(x.ad, (sayi.get(x.ad) ?? 0) + 1);
  return l.map((x) => ({ deger: kimlikDegeri(x.id), baslik: (sayi.get(x.ad) ?? 0) > 1 ? `${x.ad} (${String(x.id)})` : x.ad }));
};
// Pasif kayıt yalnız bir satırda duruyorsa listededir ki hücre adını yazsın; yeniden seçilmesini `hucreYaz` geri çevirir.
const kullanilabilir = <T extends { id: number; aktif: boolean }>(l: readonly T[], kullanilan: ReadonlySet<number | null>, ad: (t: T) => string) =>
  ayrik(l.filter((x) => x.aktif || kullanilan.has(x.id)).map((x) => ({ id: x.id, ad: `${ad(x)}${x.aktif ? '' : ' (pasif)'}` })));

export function tesisDuzenSutunlari(v: TesisVerisi, makinede: boolean): DuzenSutunu[] {
  const durum: DuzenSutunu = { anahtar: 'durum', baslik: 'Durum', tur: 'secim', acilir: true, secenekler: AKTIFLIK };
  const makineAlanlari: DuzenSutunu[] = [
    { anahtar: 'calisma', baslik: 'Makine durumu', tur: 'secim', acilir: true, secenekler: [{ deger: SECILMEDI, baslik: GIRILMEMIS }, ...MAKINE_DURUM_SECENEKLERI] },
    { anahtar: 'not', baslik: 'Not' }, { anahtar: 'tur', baslik: 'Tür' },
  ];
  if (makinede) {
    const istasyonlar = kullanilabilir(v.istasyonlar, new Set(v.makineler.map((x) => x.istasyonId)), istasyonBasligi);
    return [{ anahtar: 'kod', baslik: 'Kod' }, { anahtar: 'ad', baslik: 'Makine' }, ...makineAlanlari, { anahtar: 'istasyon', baslik: 'İstasyon', tur: 'secim', secenekler: istasyonlar }, durum];
  }
  const oranlar = operatorSecenekleri(1);
  for (const a of v.ayarlar ?? []) {
    const deger = String(Number(a.operatorIhtiyaci));
    const ek = oranlar.some((x) => x.deger === deger) ? undefined : operatorSecenekleri(Number(deger)).find((x) => x.deger === deger);
    if (ek) oranlar.push(ek);
  }
  return [
    { anahtar: 'kod', baslik: 'Kod' }, { anahtar: 'ad', baslik: 'İstasyon' }, ...makineAlanlari,
    { anahtar: 'merkez', baslik: 'İş merkezi', tur: 'secim', acilir: true, secenekler: kullanilabilir(v.merkezler, new Set(v.istasyonlar.map((i) => i.isMerkeziId)), merkezBasligi) },
    { anahtar: 'sorumlu', baslik: 'Sorumlu', tur: 'secim', secenekler: kullanilabilir(v.kisiler ?? [], new Set(v.istasyonlar.map((i) => i.sorumluKisiId)), (k) => k.ad) },
    { anahtar: 'kapasite', baslik: 'Kapasite', tur: 'secim', acilir: true, secenekler: KAPASITE_KAYNAGI_SECENEKLERI },
    { anahtar: 'verim', baslik: 'Verim %', tur: 'sayi' },
    { anahtar: 'operator', baslik: 'Operatör / makine', tur: 'secim', acilir: true, secenekler: oranlar.map((x) => ({ ...x, deger: `oran-${x.deger}` })) },
    durum,
  ];
}

const sayiMetni = (n: number) => n.toLocaleString('tr-TR', { useGrouping: false, maximumFractionDigits: 2 });

export function hucreOku(r: TesisSatiri, sutun: string): string {
  if (r.tur === 'bos') return '';
  if (sutun === 'durum') return r.aktif ? 'aktif' : 'pasif';
  if (r.tur === 'istasyon') {
    const s = r.istasyon;
    switch (sutun) {
      case 'kod': return s.kod;
      case 'ad': return s.ad;
      case 'merkez': return kimlikDegeri(s.isMerkeziId);
      case 'sorumlu': return s.sorumluKisiId === null ? '' : kimlikDegeri(s.sorumluKisiId);
      case 'kapasite': return s.kapasiteKaynagi ?? '';
      case 'verim': return r.plan === null ? '' : sayiMetni(r.plan.verim);
      case 'operator': return r.plan === null ? '' : `oran-${String(r.plan.operator)}`;
      default: return '';
    }
  }
  switch (sutun) {
    case 'kod': return r.makine.kod;
    case 'ad': return r.makine.ad;
    case 'tur': return r.makine.tur ?? '';
    case 'istasyon': return r.makine.istasyonId === null ? '' : kimlikDegeri(r.makine.istasyonId);
    case 'calisma': return r.durum?.durum ?? SECILMEDI;
    case 'not': return r.durum?.aciklama ?? '';
    default: return '';
  }
}

const ISTASYON_SUTUNLARI: ReadonlySet<string> = new Set(['kod', 'ad', 'merkez', 'sorumlu', 'kapasite', 'verim', 'operator', 'durum']);
const MAKINE_SUTUNLARI: ReadonlySet<string> = new Set(['kod', 'ad', 'tur', 'istasyon', 'durum']);

// Kapalı hücre okunur kalır. Yalnız durum yazabilen kişi makinenin tanımını açamaz (263 a); not durum satırının açıklamasıdır, durum
// girilmeden yazılamaz. Okunamayan veri üzerine yazılmaz.
export function hucreKapali(r: TesisSatiri, sutun: string, v: Pick<TesisVerisi, 'kisiler' | 'durumlar'>, yetki: TesisYetkisi): boolean {
  if (r.tur === 'bos') return true;
  if (r.tur === 'istasyon') {
    if (!yetki.istasyon || !ISTASYON_SUTUNLARI.has(sutun)) return true;
    if (sutun === 'sorumlu') return v.kisiler == null;
    return (sutun === 'verim' || sutun === 'operator') && r.plan === null;
  }
  if (sutun === 'calisma') return !yetki.makineDurumu || !r.aktif || r.durumAdi === ALINAMADI || v.durumlar == null;
  if (sutun === 'not') return !yetki.makineDurumu || !r.aktif || r.durum === null;
  return !yetki.makine || !MAKINE_SUTUNLARI.has(sutun);
}

export type HucreSonucu =
  | { tur: 'gonder'; yol: string; govde: unknown }
  // Pasife alma önce açık işleri sorar; onaylanınca `KAPAT` sütunuyla yeniden gelir.
  | { tur: 'kapat' }
  | { tur: 'hata'; ileti: string };
export const KAPAT = 'kapat';

const hata = (ileti: string): HucreSonucu => ({ tur: 'hata', ileti });
const LISTEDEN = 'Listeden seçin; yazdığınız kayıt bulunamadı.';

function kunye(sutun: 'kod' | 'ad', deger: string): { alan: Record<string, string> } | { ileti: string } {
  const ad = sutun === 'kod' ? 'Kod' : 'Ad';
  const sinir = sutun === 'kod' ? 24 : 120;
  if (deger === '') return { ileti: `${ad} boş olamaz.` };
  if (deger.length > sinir) return { ileti: `${ad} en çok ${String(sinir)} karakter olabilir.` };
  return { alan: { [sutun]: deger } };
}

function istasyonYaz(r: IstasyonSatiri, sutun: string, deger: string, v: TesisVerisi): HucreSonucu | null {
  const s = r.istasyon;
  const kayit = (d: Parameters<typeof istasyonGovdesi>[1]): HucreSonucu => ({ tur: 'gonder', yol: `/istasyonlar/${String(s.id)}/guncelle`, govde: istasyonGovdesi(s, d) });
  const plan = (d: { verimYuzde?: number; operatorIhtiyaci?: number }): HucreSonucu | null => (r.plan === null ? null : {
    tur: 'gonder', yol: `/istasyonlar/${String(s.id)}/plan-ayari`, govde: { verimYuzde: r.plan.verim, operatorIhtiyaci: r.plan.operator, ...d, surum: r.plan.surum },
  });
  switch (sutun) {
    case 'kod': case 'ad': { const x = kunye(sutun, deger); return 'ileti' in x ? hata(x.ileti) : kayit(x.alan); }
    case 'merkez': {
      const m = v.merkezler.find((x) => x.id === kimligi(deger));
      if (!m) return hata(deger === '' ? 'İstasyonun iş merkezi boş bırakılamaz.' : LISTEDEN);
      return m.aktif ? kayit({ isMerkeziId: m.id }) : hata('Pasif iş merkezine istasyon taşınamaz.');
    }
    case 'sorumlu': {
      if (deger === '') return kayit({ sorumluKisiId: null });
      const k = (v.kisiler ?? []).find((x) => x.id === kimligi(deger));
      if (!k) return hata(LISTEDEN);
      return k.aktif ? kayit({ sorumluKisiId: k.id }) : hata('Pasif kişi sorumlu seçilemez.');
    }
    case 'kapasite': return kayit({ kapasiteKaynagi: deger === '' ? null : deger as KapasiteKaynagi });
    case 'verim': {
      const n = sayiCoz(deger);
      return n === null || !(n >= 1 && n <= 200) ? hata('Verim 1 ile 200 arasında bir sayı olmalı.') : plan({ verimYuzde: n });
    }
    case 'operator': return deger.startsWith('oran-') ? plan({ operatorIhtiyaci: Number(deger.slice(5)) }) : hata('Operatör ihtiyacı boş bırakılamaz.');
    case 'durum': return deger === 'aktif' ? kayit({ aktif: true }) : deger === 'pasif' ? { tur: 'kapat' } : hata('Aktif ya da Pasif seçin.');
    case KAPAT: return s.aktif ? kayit({ aktif: false }) : null;
    default: return null;
  }
}

function makineYaz(r: MakineSatiri, sutun: string, deger: string, v: TesisVerisi): HucreSonucu | null {
  const x = r.makine;
  const kayit = (d: Parameters<typeof makineGovdesi>[1]): HucreSonucu => ({ tur: 'gonder', yol: `/makineler/${String(x.id)}/guncelle`, govde: makineGovdesi(x, d) });
  const durum = (d: MakineDurumu['durum'], aciklama: string | null): HucreSonucu =>
    ({ tur: 'gonder', yol: `/makineler/${String(x.id)}/durum`, govde: { durum: d, aciklama, surum: r.durum?.surum ?? 0 } });
  switch (sutun) {
    case 'kod': case 'ad': { const k = kunye(sutun, deger); return 'ileti' in k ? hata(k.ileti) : kayit(k.alan); }
    case 'tur': return deger.length > 200 ? hata('Tür en çok 200 karakter olabilir.') : kayit({ tur: deger === '' ? null : deger });
    case 'istasyon': {
      if (deger === '') return kayit({ istasyonId: null });
      const i = v.istasyonlar.find((s) => s.id === kimligi(deger));
      if (!i) return hata(LISTEDEN);
      return i.aktif ? kayit({ istasyonId: i.id }) : hata('Pasif istasyona makine taşınamaz.');
    }
    case 'calisma': {
      const d = MAKINE_DURUM_SECENEKLERI.find((s) => s.deger === deger);
      return d ? durum(d.deger as MakineDurumu['durum'], r.durum?.aciklama ?? null) : hata('Girilmiş durum boşaltılamaz; Çalışır, Arıza ya da Bakımda seçin.');
    }
    case 'not':
      if (deger.length > 200) return hata('Not en çok 200 karakter olabilir.');
      return r.durum === null ? hata('Önce çalışma durumunu girin.') : durum(r.durum.durum, deger === '' ? null : deger);
    case 'durum': return deger === '' ? hata('Aktif ya da Pasif seçin.') : kayit({ aktif: deger === 'aktif' });
    default: return null;
  }
}

// Yazılan değer kayıttakiyle aynıysa null: istek gitmez.
export function hucreYaz(r: TesisSatiri, sutun: string, ham: string, v: TesisVerisi): HucreSonucu | null {
  const deger = ham.trim();
  if (r.tur === 'bos' || (sutun !== KAPAT && deger === hucreOku(r, sutun))) return null;
  return r.tur === 'istasyon' ? istasyonYaz(r, sutun, deger, v) : makineYaz(r, sutun, deger, v);
}
