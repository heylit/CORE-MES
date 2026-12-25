import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { ParcaRevizyonlariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { yeniCizimYazisi } from '#paylasilan/sozlesme/emir-durumu.ts';
import { parcaRevMetni } from '../../../uretim-emirleri/disari.ts';
import { tarih } from '../bicim.ts';
import { RR_ANAHTARI } from '../veri.ts';
import { acikMi, type Emir } from './kurallar.ts';

// 3755: "Rev" emrin parça (çizim) revizyonudur; rota revizyonu ayrı ve ikincil "Rota B" yazılır. Kod sunucudan gösterim kuralıyla gelir ("R01" -> "01").
export const revMetni = parcaRevMetni;
export const rotaHarfMetni = (harf: string | null | undefined): string | null => (harf ? `Rota ${harf}` : null);

export function useParcaRevizyonlari(malzemeNo: number | null, rotaRevizyonId: number | null, etkin = true, emirId: number | null = null) {
  return useQuery({
    queryKey: [...RR_ANAHTARI, 'parca-revizyonlari', malzemeNo, rotaRevizyonId, emirId] as const,
    enabled: etkin && malzemeNo !== null && malzemeNo > 0,
    queryFn: () => api.get<ParcaRevizyonlariCevabi>(
      `/adimli-emirler/parca-revizyonlari?malzemeNo=${String(malzemeNo)}${rotaRevizyonId === null ? '' : `&rotaRevizyonId=${String(rotaRevizyonId)}`}${emirId === null ? '' : `&emirId=${String(emirId)}`}`),
    retry: false,
  });
}

// Seçenek metni: "Rev 01 · yayında · 20.11.2026".
export const revizyonSecenegi = (r: ParcaRevizyonlariCevabi['revizyonlar'][number]) => ({
  deger: String(r.revizyonId), baslik: `${revMetni(r.kod)} · ${r.durum === 'yayinda' ? 'yayında' : 'eski'} · ${tarih(r.yayinlandi.slice(0, 10))}`,
});

// Başlıktaki rozet: "Rev 00" ve yanında ikincil "Rota B"; kodu yazılmamış çizimde "Rev kodu yok", seçilmemişte kesikli "Rev —".
export function ParcaRevRozeti({ emir: o, rotaHarfi }: { emir: Emir; rotaHarfi: string | null }) {
  const secildi = o.parcaRevId != null;
  return (
    <span className="tc-rr3-rev">
      <b className="tc-rr3-rev-kod" data-bos={secildi ? undefined : ''}>{secildi && o.parcaRev == null ? 'Rev kodu yok' : revMetni(o.parcaRev)}</b>
      {rotaHarfMetni(rotaHarfi) && <small className="tc-rr3-rev-rota">{rotaHarfMetni(rotaHarfi)}</small>}
    </span>
  );
}

// Ayrıntıdaki uyarı: kartta yeni revizyon yayında (emir değişmez) ya da açık emirde revizyon seçilmemiş (emir sayfasına bağlantı).
export function ParcaRevizyonuUyarisi({ emir: o }: { emir: Emir }) {
  const urunNo = Number(o.itemId);
  const liste = useParcaRevizyonlari(Number.isInteger(urunNo) ? urunNo : null, null, true, o.kayitNo ?? null).data;
  if (liste === undefined || !acikMi(o)) return null;
  const secildi = o.parcaRevId != null;
  if (secildi && liste.yeniCizim != null) {
    const yazi = yeniCizimYazisi(o.parcaRev ?? null, liste.yeniCizim, tarih(liste.yeniCizim.yayinlandi.slice(0, 10)));
    return (
      <div className="tc-rr3-uyari-kutu" data-ton="bilgi" role="status">
        <Simge ad="file" />
        <span><b>{yazi.baslik}</b> {yazi.metin}</span>
      </div>
    );
  }
  if (secildi || liste.revizyonlar.length === 0) return null;
  // Bu panel salt okunurdur (emrin ana yeri Üretim Emirleri); seçim emrin kendi sayfasındadır.
  return (
    <div className="tc-rr3-uyari-kutu" role="status">
      <Simge ad="alert" />
      <span>
        <b>Parça revizyonu seçilmemiş.</b> Üretimi durdurmaz; refakat kartı ve etiketler kartın güncel çizim revizyonunu basar.{' '}
        <Link to={`/uretim-emirleri/${String(o.kayitNo)}`}>Revizyonu emir sayfasında seç</Link>
      </span>
    </div>
  );
}
