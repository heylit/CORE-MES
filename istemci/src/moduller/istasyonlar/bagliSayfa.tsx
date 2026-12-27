import { Link } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { IstasyonTipi, SurumluIstasyon } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { Simge } from '../../ortak/arayuz/index.ts';

// 2166-4 a: istasyonun bağlı sayfası tipe göre sabittir; bağlantıyı yalnız o sayfayı açabilen görür (sayfa yetkisi rolden).
export const ISTASYON_TIPI_SAYFASI: Readonly<Record<IstasyonTipi, { yol: string; ad: string; islem: Islem; simge: SimgeAdi } | null>> = {
  talasli: { yol: '/cnc-kurulum', ad: 'CNC Kurulum', islem: 'sayfa.cnc-kurulum', simge: 'cpu' },
  kalite: { yol: '/kalite-merkezi', ad: 'Kalite Merkezi', islem: 'sayfa.kalite-merkezi', simge: 'clipboard-check' },
  markalama: { yol: '/markalama', ad: 'Markalama', islem: 'sayfa.markalama', simge: 'tag' },
  depo: { yol: '/stok', ad: 'Stok', islem: 'sayfa.stok', simge: 'pallet' },
  boya: null,
  montaj: null,
  tesviye: null,
};

export function BagliSayfaBaglantisi({ s, islemler }: { s: SurumluIstasyon; islemler: readonly string[] }) {
  const sayfa = ISTASYON_TIPI_SAYFASI[s.tip];
  if (sayfa === null || !islemler.includes(sayfa.islem)) return null;
  return (
    <Link to={sayfa.yol} className="tc-ist-bag" aria-label={`${s.kod} bağlı sayfa: ${sayfa.ad}`} title={sayfa.ad}>
      <Simge ad={sayfa.simge} boyut="k" /> {sayfa.ad}
    </Link>
  );
}

// Harita yerleşmemiş makineler listesiyle açılır; istasyon verilirse o satır vurgulanır (CNC Kurulum ile adres sözleşmesi, kart #1296).
export const haritaAdresi = (istasyonId?: number): string => `/atolye?suzgec=yerlesmemis${istasyonId === undefined ? '' : `&istasyon=${String(istasyonId)}`}`;
