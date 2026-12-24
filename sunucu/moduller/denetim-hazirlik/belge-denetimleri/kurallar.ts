import {
  AZAMI_BELGE_DENETIMI_ACIKLAMASI, AZAMI_BELGE_DENETIMI_SONUCU, AZAMI_BELGE_DENETIMI_TURU, AZAMI_KURULUS,
} from '#paylasilan/sozlesme/belge-denetimleri.ts';
import type { BelgeDenetimiDurumu } from '#paylasilan/sozlesme/belge-denetimleri.ts';
import { DENETIM_BELGELERI } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { DenetimBelgesi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { Veri } from '../kurallar.ts';

// Belge denetimlerinin kuralları ve eski kayıttaki denetim takviminin okunması. Saf.

export const BELGE_ADLARI: Readonly<Record<DenetimBelgesi, string>> = { iso9001: 'ISO 9001', as9100: 'AS9100', iso27001: 'ISO 27001', eydep: 'EYDEP' };

const GUN_MS = 86_400_000;
export const gunEkle = (gun: string, n: number): string => new Date(Date.parse(gun) + n * GUN_MS).toISOString().slice(0, 10);
export const gunFarki = (once: string, sonra: string): number => Math.round((Date.parse(sonra) - Date.parse(once)) / GUN_MS);
// 31 Şubat gibi tarih metin olarak biçimlidir ama takvimde yoktur.
const gunMu = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && gunEkle(d, 0) === d;

// Eski denetim kaydı prototip biçimindedir (tek belge, `deger` JSON metni). İstemcinin örnek profili (kurallar/profil.ts ORNEK_PROFIL_ADI)
// gerçek kayıt değildir, atlanır.
export const ORNEK_PROFIL_ADI = 'Örnek: Anadolu Hassas İşleme A.Ş. (demo)';
export interface EskiDenetim {
  kimlik: string; ustKimlik: string | null; belge: DenetimBelgesi | null; tur: string; sonGun: boolean; baslangic: string | null; bitis: string | null;
  durum: BelgeDenetimiDurumu; kurulus: string | null; aciklama: string | null; sonuc: string | null;
  // Yeni yere kopyalanamıyorsa nedeni.
  sorun: string | null;
}

const nesne = (d: unknown): Veri | null => (d !== null && typeof d === 'object' && !Array.isArray(d) ? (d as Veri) : null);
const nesneler = (d: unknown): Veri[] => (Array.isArray(d) ? (d as unknown[]).map(nesne).filter((x) => x !== null) : []);
const metin = (d: unknown): string => (typeof d === 'string' ? d.trim() : '');
const sayi = (d: unknown): number => (typeof d === 'number' && Number.isFinite(d) ? d : 0);
const belgeMi = (d: string): d is DenetimBelgesi => (DENETIM_BELGELERI as readonly string[]).includes(d);
const BULGU_ADI: Readonly<Record<string, string>> = { major: 'Majör', minor: 'Minör', obs: 'Gözlem' };
const DURUMLAR: Readonly<Record<string, BelgeDenetimiDurumu>> = { plan: 'planli', done: 'yapildi', cancel: 'iptal' };

function sonucMetni(res: Veri | null): string {
  if (res === null) return '';
  const bulgular = nesneler(res['items']).map((b) => `${BULGU_ADI[metin(b['lvl'])] ?? 'Bulgu'}${metin(b['c']) || metin(b['g']) ? ` ${metin(b['c']) || metin(b['g'])}` : ''}: ${metin(b['t']) || 'açıklama yazılmamış'}`);
  const sayilar = ([['major', 'majör'], ['minor', 'minör'], ['obs', 'gözlem']] as const).flatMap(([k, ad]) => (sayi(res[k]) > 0 ? [`${String(sayi(res[k]))} ${ad}`] : []));
  const alanlar = Object.entries(nesne(res['areas']) ?? {}).flatMap(([k, v]) => (typeof v === 'number' ? [`${k} ${String(v)}`] : []));
  return [
    typeof res['score'] === 'number' ? `${String(res['score'])} puan` : '', sayilar.join(', '), alanlar.length > 0 ? `Alan puanları: ${alanlar.join(', ')}` : '', ...bulgular,
  ].filter((x) => x !== '').join('\n');
}

export function eskiDenetimleriOku(veri: Veri | null): EskiDenetim[] | null {
  if (veri === null) return [];
  let depo: unknown;
  try { depo = JSON.parse(metin(veri['deger'])); } catch { return null; }
  const data = nesne(nesne(depo)?.['data']);
  if (data === null) return null;
  const profiller = Object.entries(data).flatMap(([id, ham]) => {
    const p = nesne(ham);
    const firma = metin(nesne(p?.['profile'])?.['firma']);
    return p === null || firma === ORNEK_PROFIL_ADI ? [] : [{ id, p, firma }];
  });
  const gorulen = new Set<string>();
  return profiller.flatMap(({ id: pid, p, firma }) => nesneler(p['audits']).map((a): EskiDenetim => {
    const [id, ham, tarih, bitis, ust] = [metin(a['id']), metin(a['prog']), metin(a['date']), metin(a['end']), metin(a['parent'])];
    const kimlik = `${pid}/${id}`;
    const sonGun = a['kind'] === 'deadline';
    const durum = DURUMLAR[metin(a['status'])];
    const tur = metin(a['type']) || (sonGun ? 'Son gün' : 'Denetim');
    const kurulus = metin(a['cb']);
    // Birden çok firmanın kaydı varsa tarihin hangisinden geldiği kaybolmasın.
    const aciklama = [metin(a['note']), profiller.length > 1 ? `Eski kayıttaki firma: ${firma || 'adsız'}` : ''].filter((x) => x !== '').join('\n');
    const sonuc = durum === 'yapildi' ? sonucMetni(nesne(a['res'])) : '';
    const uzun = tur.length > AZAMI_BELGE_DENETIMI_TURU || kurulus.length > AZAMI_KURULUS || aciklama.length > AZAMI_BELGE_DENETIMI_ACIKLAMASI || sonuc.length > AZAMI_BELGE_DENETIMI_SONUCU;
    const sorun = id === '' ? 'kayıt numarası yok' : gorulen.has(kimlik) ? 'aynı numarayla iki kayıt var' : !belgeMi(ham) ? 'hangi belgeye ait olduğu okunamadı'
      : !gunMu(tarih) ? 'tarihi okunamadı' : bitis !== '' && (!gunMu(bitis) || bitis < tarih) ? 'bitiş tarihi hatalı' : durum === undefined ? 'durumu okunamadı' : uzun ? 'metni çok uzun' : null;
    gorulen.add(kimlik);
    return {
      kimlik, ustKimlik: sonGun && ust !== '' ? `${pid}/${ust}` : null, belge: belgeMi(ham) ? ham : null, tur, sonGun, baslangic: gunMu(tarih) ? tarih : null,
      bitis: !gunMu(tarih) ? null : !sonGun && gunMu(bitis) && bitis >= tarih ? bitis : tarih, durum: durum ?? 'planli',
      kurulus: kurulus || null, aciklama: aciklama || null, sonuc: sonuc || null, sorun,
    };
  }));
}

export const eskiDenetimAdi = (d: EskiDenetim): string => [d.belge === null ? null : BELGE_ADLARI[d.belge], d.tur, d.baslangic?.split('-').reverse().join('.')].filter((x) => x != null).join(' ');
