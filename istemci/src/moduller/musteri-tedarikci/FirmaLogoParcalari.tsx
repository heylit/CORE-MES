import { lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LogoCariAramaCevabi, LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { FirmaAramaTuru, FirmaLogoAlmaOzellikleri, FirmaLogoParcalari, LogoCariSecenegi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4515 D4: başka modüllerin firma aramasına "Logo'da" satırları ve Logo'dan alma formu (ortak yuva firma-logo-yuvasi.tsx, main.tsx kurar).
// Arama ucu ve alma komutu bugünküdür (GET /musteri-tedarikci/logo-cari/ara, firma formunun Logo'dan alma kaydı); ikisi de musteri-tedarikci.yaz ister.
const EN_AZ = 3;
export const YETKI_ILETISI = 'Logo\'dan firma almak için müşteri ve tedarikçi kartı yazma yetkisi gerekir.';
export const LOGO_KAPALI_ILETISI = 'Logo\'da arama kapalı; yöneticiye bildirin.';
const LOGO_HATA_ILETISI = 'Logo\'da aranamadı.';
// 4552: satır eylemleri ayrı yüklenir (firma formu gibi); yalnız Logo'da eksik listesi açılınca gelir.
const CariEylemleri = lazy(() => import('./LogoCariEylemleri.tsx').then((m) => ({ default: m.LogoCariEylemleri })));
const FirmaFormu = lazy(() => import('./FirmaFormu.tsx').then((m) => ({ default: m.FirmaFormu })));

function useArama(metin: string): { secenekler: readonly LogoCariSecenegi[]; ileti: string | null; araniyor: boolean } {
  const yazar = useYetki().var('musteri-tedarikci.yaz');
  const q = metin.trim();
  const sonuc = useQuery({
    queryKey: anahtarlar.logoCari(q),
    queryFn: () => api.get<LogoCariAramaCevabi>(`/musteri-tedarikci/logo-cari/ara?q=${encodeURIComponent(q)}`),
    enabled: yazar && q.length >= EN_AZ,
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (q.length < EN_AZ) return { secenekler: [], ileti: null, araniyor: false };
  if (!yazar) return { secenekler: [], ileti: YETKI_ILETISI, araniyor: false };
  if (sonuc.isError) return { secenekler: [], ileti: LOGO_HATA_ILETISI, araniyor: false };
  const d = sonuc.data;
  if (d === undefined) return { secenekler: [], ileti: null, araniyor: true };
  // Sunucunun iletisi ayar ve ortam değişkeni adlarını söyler; arayan kişiye yalnız ne yapacağı yazılır (Arayüz bakışı, 4508 D4).
  if (d.durum !== 'tamam') return { secenekler: [], ileti: d.durum === 'hata' ? LOGO_HATA_ILETISI : LOGO_KAPALI_ILETISI, araniyor: false };
  // CORE'da eşi olan cari (kayıt, kod, vergi no) CORE satırıyla zaten gelir; alınamayan (kodu sığmayan) gösterilmez.
  return {
    secenekler: d.cariler.filter((c) => c.eslesme === null && c.alinamaz === null)
      .map((c) => ({ logoKayitNo: c.logoKayitNo, kod: c.kod, ad: c.ad ?? c.kod, crm: c.logoCrm ?? 'bilinmiyor', kaynak: c })),
    ileti: null,
    araniyor: false,
  };
}

// Aramanın türüne uymayan Logo türü (müşteri aramasında tedarikçi) forma "ikisi" olarak gelir: alınan firma aramada seçilebilsin; kişi değiştirebilir.
export function oneriTuru(logo: LogoCariSatiri['oneri']['tur'], tur: FirmaAramaTuru): LogoCariSatiri['oneri']['tur'] {
  return logo === tur || logo === 'ikisi' ? logo : 'ikisi';
}

export function AlmaPenceresi({ secenek, tur, kapat, alindi }: FirmaLogoAlmaOzellikleri) {
  const c = secenek.kaynak as LogoCariSatiri;
  return (
    <Suspense fallback={null}>
      <FirmaFormu firma={null} varsayilanTur={tur} logodan={{ ...c, oneri: { ...c.oneri, tur: oneriTuru(c.oneri.tur, tur) } }} kapat={kapat}
        varOlan={{ etiket: 'Bunu seç', uygun: (f) => f.aktif && oneriTuru(f.tur, tur) === f.tur, yap: (f) => { alindi({ id: f.id, kod: f.kod, ad: f.ad }); } }}
        kaydedildi={(f) => { alindi({ id: f.id, kod: f.kod, ad: f.ad }); }} />
    </Suspense>
  );
}

export const FIRMA_LOGO_PARCALARI: FirmaLogoParcalari = { useArama, AlmaPenceresi, CariEylemleri };
