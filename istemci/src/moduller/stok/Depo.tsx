import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { GozKalemi, KayitCevabi } from '#paylasilan/sozlesme/atolye.ts';
import type { DepoRaflariGovdesi, HaritaOzetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { DepoPaneli } from '../atolye/disari.ts';
import type { DepoYazimi } from '../atolye/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { KodDegisimPenceresi, type KoduDegisen } from './Etiketler.tsx';
import { SayfaBasi, hataMetni, useIslem } from './ortak.tsx';
import { RafKodGecisiUyarisi } from './RafKodGecisi.tsx';
import './stok.css';

// Depo: Fabrika Haritası'nın depo görünümü, yalnız stok deposu yapılmış bölümlerle (kart #1304). Raf ve göz haritada tek
// kayıttır; burada eklenen ya da düzenlenen raf haritada da aynıdır. Gözün stoğu stoktan okunur.
export function Depo({ gomulu = false, ilk = null }: { gomulu?: boolean; ilk?: { salonId: number; rafId: number } | null } = {}) {
  // Gömülü depo paneli rafı raf eylemiyle, göz kalemini depo haritası eylemiyle yazar; panel ikisi birden olana yazılır (3165 a).
  const rafYazar = useIslem('stok.raf-yaz');
  const haritaYazar = useIslem('stok.harita-yaz');
  const tanimlar = rafYazar && haritaYazar;
  const istemci = useQueryClient();
  // 3135 a: kayıttan sonraki eşleme kodu değişen konumları döner; eski etiket okunmaz, pencere yeniden basmayı önerir.
  const [degisenler, setDegisenler] = useState<KoduDegisen[]>([]);
  // Harita yetkisi olmayan tanım yetkilisi yalnız depo bölümünün rafını ve göz kalemini stok uçlarıyla yazar (DEP-61). Raf
  // kaydıyla yeni gözler aynı işlemde stok konumu olur, stok ekranları tazelenir.
  const depoYazimi = useMemo<DepoYazimi | null>(() => (tanimlar ? {
    rafKaydet: async (salonId: number, govde: DepoRaflariGovdesi) => {
      // 4604: eşleme kayıtla aynı işlemdedir; kodu değişen konumlar kayıt cevabında gelir.
      const c = await api.post<KayitCevabi>(`/stok/depo-bolumleri/${salonId}/raflari-kaydet`, govde);
      if (c.koduDegisenler.length > 0) setDegisenler(c.koduDegisenler);
      void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      return c;
    },
    kalemYaz: (govde) => api.post<GozKalemi>('/stok/depo-goz-kalemleri/yaz', govde),
    kalemSil: async (id) => { await api.post<undefined>('/stok/depo-goz-kalemleri/sil', { id }); },
  } : null), [tanimlar, istemci]);
  const o = useQuery({ queryKey: [...anahtarlar.hepsi, 'harita-ozeti'], queryFn: () => api.get<HaritaOzetiCevabi>('/stok/harita-ozeti') });
  const salonIdler = useMemo(() => o.data?.bolumler.filter((b) => b.depoKod !== null).map((b) => b.salonId), [o.data]);
  return (
    <section className="tc-stok">
      {!gomulu && <SayfaBasi baslik="Depo" aciklama="Raflar, bölmeler ve gözler. Göze basınca içindeki stok açılır." />}
      <RafKodGecisiUyarisi />
      {o.isError && <DurumKutusu durum="hata" mesaj={hataMetni(o.error)} yenile={() => void o.refetch()} />}
      {o.isPending && <DurumKutusu durum="yukleniyor" />}
      {salonIdler && salonIdler.length === 0 && (
        <>
          <DurumKutusu durum="bos" mesaj="Fabrika Haritası'nda stok deposu yapılmış bölüm yok." />
          {haritaYazar && <Link to="/ayarlar?sekme=moduller&modul=stok"><Dugme simge="tool">Sistem Ayarları'nda bölümü depo yap</Dugme></Link>}
        </>
      )}
      {salonIdler && salonIdler.length > 0 && <DepoPaneli salonIdler={salonIdler} depoYazimi={depoYazimi} ilk={ilk} />}
      {degisenler.length > 0 && <KodDegisimPenceresi degisenler={degisenler} kapat={() => setDegisenler([])} />}
    </section>
  );
}
