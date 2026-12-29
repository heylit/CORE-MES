import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TdListeCevabi, TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { FirmaKaydi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Rozet } from '../../../ortak/arayuz/Rozet.tsx';
import type { Sutun } from '../../../ortak/arayuz/Tablo.tsx';
import { api } from '../../../ortak/veri/api.ts';
import { TD_DURUM_ADLARI, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import './sutunlar.css';
import { DurumRozeti, TD_LISTE_ANAHTARI, puanMetni, tarihMetni } from '../tedarikciler/degerlendirme/ortak.tsx';

// En yakın geçerlilik sınırı: sonraki değerlendirme ya da şartlı onayın DF bitişi; ikisi yoksa null.
export function onayGecerliligi(s: TdListeSatiri): { tarih: string; neden: string } | null {
  const adaylar = [
    s.sonrakiDegerlendirme === null ? null : { tarih: s.sonrakiDegerlendirme, neden: 'değerlendirme' },
    s.dfBitis === null ? null : { tarih: s.dfBitis, neden: 'DF' },
  ].filter((a) => a !== null);
  return adaylar.reduce<{ tarih: string; neden: string } | null>((en, a) => (en === null || a.tarih < en.tarih ? a : en), null);
}

const useDegerlendirmeler = (gorur: boolean) => useQuery({
  queryKey: TD_LISTE_ANAHTARI, enabled: gorur,
  queryFn: () => api.get<TdListeCevabi>('/kalite-merkezi/tedarikci-degerlendirmeleri'),
});
// Süre atölyenin gününe göre dolar; bitiş günü henüz geçerlidir.
const doldu = (t: string): boolean => t < new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' }).format(new Date());
function bitisHucresi(t: string | null | undefined, neden?: string): ReactNode {
  if (!t) return null;
  const gecti = doldu(t);
  const ipucu = [neden && `Neden: ${neden}`, gecti && 'süresi doldu'].filter(Boolean).join(', ');
  return <span className={gecti ? 'sa-fs-doldu' : undefined} title={ipucu === '' ? undefined : ipucu.charAt(0).toLocaleUpperCase('tr-TR') + ipucu.slice(1)}>{tarihMetni(t)}</span>;
}
const GOR = 'kalite-merkezi.tedarikci-gor' satisfies Islem;

// 4524 D1: 4513 değerlendirme listesi (onay, onay bitişi, belge, ilk ve 4509 sipariş puanı) firma listesine sütun olarak gelir. Görmeyen
// kullanıcıda sütun yok. Değerlendirme gelmeden ya da okunamayınca hücre bunu söyler: "Değerlendirme yok" ya da boş puan gibi okunmaz.
export function useDegerlendirmeSutunlari(satirlar: readonly FirmaKaydi[], islemler: readonly Islem[]): Sutun<FirmaKaydi>[] {
  const gorur = islemler.includes(GOR);
  const q = useDegerlendirmeler(gorur);
  // Yalnız yuvanın verdiği (müşteri olmayan) satırlar veri alır.
  const harita = useMemo(() => {
    const idler = new Set(satirlar.map((s) => s.id));
    return new Map((q.data?.firmalar ?? []).filter((f) => idler.has(f.id)).map((f) => [f.id, f]));
  }, [q.data, satirlar]);
  if (!gorur) return [];
  const bekleyen = q.data !== undefined ? null : q.isError ? 'Okunamadı' : 'Yükleniyor';
  const al = (f: FirmaKaydi) => harita.get(f.id) ?? null;
  const bitis = (f: FirmaKaydi) => { const s = al(f); return s === null ? null : onayGecerliligi(s); };
  const durumAdi = (f: FirmaKaydi): string | null => { if (bekleyen !== null) return null; const d = al(f)?.durum ?? null; return d === null ? 'Değerlendirme yok' : TD_DURUM_ADLARI[d]; };
  const hucre = (icerik: (f: FirmaKaydi) => ReactNode) => (f: FirmaKaydi): ReactNode => (bekleyen === null ? icerik(f) : <span className="sa-fs-soluk">{bekleyen}</span>);
  const tarih = (t: string | null | undefined): string | null => (t ? tarihMetni(t) : null);
  return [
    { anahtar: 'td-onay', baslik: 'Onay', kirilmaz: true, csv: durumAdi, hucre: hucre((f) => <DurumRozeti durum={al(f)?.durum ?? null} />) },
    {
      anahtar: 'td-onay-bitis', baslik: 'Onay bitişi', kirilmaz: true, siraDegeri: (f) => bitis(f)?.tarih ?? null, csv: (f) => tarih(bitis(f)?.tarih),
      // Bitişin nedeni (sonraki değerlendirme ya da düzeltici faaliyet) ipucundadır.
      hucre: hucre((f) => { const g = bitis(f); return bitisHucresi(g?.tarih, g?.neden); }),
    },
    { anahtar: 'td-belge', baslik: 'Belge bitişi', kirilmaz: true, siraDegeri: (f) => al(f)?.belgeBitis ?? null, csv: (f) => tarih(al(f)?.belgeBitis), hucre: hucre((f) => bitisHucresi(al(f)?.belgeBitis)) },
    {
      // Sıra son sipariş puanına göredir; o yoksa ilk puana.
      anahtar: 'td-puan', baslik: 'İlk / sipariş puanı', hizala: 'sag', mono: true, kirilmaz: true, siraDegeri: (f) => al(f)?.anlikPuan ?? al(f)?.ilkPuan ?? null,
      csv: (f) => (al(f) === null ? null : `${puanMetni(al(f)?.ilkPuan ?? null)} / ${puanMetni(al(f)?.anlikPuan ?? null)}`),
      hucre: hucre((f) => { const s = al(f); return s === null || (s.ilkPuan === null && s.anlikPuan === null) ? null : `${puanMetni(s.ilkPuan)} / ${puanMetni(s.anlikPuan)}`; }),
    },
  ];
}

// Tümü ve Pasif süzgecinde onay sütunu yoktur; onayı sorunlu tedarikçi ilişkinin yanında yazar. Değerlendirmesi olmayan ya da onayı süren
// tedarikçi uyarılmaz, değerlendirme okunmadan da bir şey söylenmez.
const ONAYSIZ: readonly TdDurumu[] = ['uygun_degil', 'askida', 'listeden_cikarildi'];
export function useDegerlendirmeUyarisi(islemler: readonly Islem[]): (firmaId: number) => ReactNode {
  const q = useDegerlendirmeler(islemler.includes(GOR));
  const harita = useMemo(() => new Map((q.data?.firmalar ?? []).map((f) => [f.id, f.durum])), [q.data]);
  return (id) => {
    const d = harita.get(id) ?? null;
    if (d === 'sartli_onayli') return <Rozet ton="uyari">Şartlı</Rozet>;
    return d !== null && ONAYSIZ.includes(d) ? <span title={TD_DURUM_ADLARI[d]}><Rozet ton="hata">Onaysız</Rozet></span> : null;
  };
}
