import { TD_DURUM_ADLARI, TD_UYARI_ADLARI, type TdDurumu } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { Rozet, type RozetTonu } from '../../../../ortak/arayuz/Rozet.tsx';

// 4513 (karar a, madde 1): tedarikçi değerlendirmesi Satın alma > Tedarikçiler'de; veri ve onay Kalite Merkezi'nde (236 a).
export const TD_LISTE_ANAHTARI = ['kalite-merkezi', 'tedarikci-degerlendirmeleri'] as const;
const DURUM_TONU: Record<TdDurumu, RozetTonu> = {
  aday: 'bilgi', onay_bekliyor: 'uyari', onayli: 'tamam', sartli_onayli: 'uyari', uygun_degil: 'hata', askida: 'hata',
  listeden_cikarildi: 'pasif', kapsam_disi: 'pasif',
};
export const puanMetni = (n: number | null): string => (n === null ? '–' : n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const tarihMetni = (t: string | null): string => (t === null ? '–' : `${t.slice(8, 10)}.${t.slice(5, 7)}.${t.slice(0, 4)}`);
export function DurumRozeti({ durum }: { durum: TdDurumu | null }) {
  return durum === null ? <Rozet ton="pasif" gorunum="cizgi">Değerlendirme yok</Rozet> : <Rozet ton={DURUM_TONU[durum]}>{TD_DURUM_ADLARI[durum]}</Rozet>;
}


// D5: satırdaki uyarılar; tarihli olanlar tarihini taşır (DF bitişi, en erken belge bitişi, sonraki değerlendirme).
export function UyariRozetleri({ satir }: { satir: TdListeSatiri }) {
  if (satir.uyarilar.length === 0) return <>–</>;
  const tarih = { degerlendirme_yakin: satir.sonrakiDegerlendirme, belge_bitti: satir.belgeBitis, df_acik: satir.dfBitis, form_donmedi: null } as const;
  return (
    <span className="td-alt">
      {satir.uyarilar.map((u) => (
        <Rozet key={u} ton={u === 'belge_bitti' ? 'hata' : 'uyari'} gorunum="cizgi">
          {TD_UYARI_ADLARI[u]}{tarih[u] === null ? '' : ` · ${tarihMetni(tarih[u])}`}
        </Rozet>
      ))}
    </span>
  );
}
