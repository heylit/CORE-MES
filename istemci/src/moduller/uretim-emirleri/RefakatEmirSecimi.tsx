import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BitenEmirlerCevabi, EmirAyrintiCevabi, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AramaliSecim, type AramaliSecenek } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// 5425: Kayıtlar sayfasında refakat görünümünün emri. Açık emirler listeden, bitenler yazdıkça sunucudan gelir (yüzlerce biten emir baştan okunmaz).

const ARAMA_BEKLEME_MS = 300;
const EN_AZ_HARF = 2;
const secenegi = (e: Pick<IzlemeEmri, 'id' | 'emirNo' | 'parcaNo' | 'parcaAd'>, biten: boolean): AramaliSecenek =>
  ({ deger: String(e.id), baslik: `${e.emirNo} · ${e.parcaAd}`, alt: biten ? `${e.parcaNo} · kapalı emir` : e.parcaNo });

export function RefakatEmirSecimi({ emirId, sec }: { emirId: number | null; sec: (id: number) => void }) {
  const [metin, setMetin] = useState('');
  const [ara, setAra] = useState('');
  useEffect(() => {
    const z = setTimeout(() => { setAra(metin.trim()); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [metin]);
  const acik = useQuery({ queryKey: anahtarlar.liste(''), queryFn: () => api.get<IzlemeListeCevabi>('/uretim-emirleri?istasyonsuz=1') });
  const aranir = ara.length >= EN_AZ_HARF;
  const biten = useQuery({
    queryKey: anahtarlar.bitenler('', ara, 1),
    queryFn: () => api.get<BitenEmirlerCevabi>(`/uretim-emirleri/bitenler?${new URLSearchParams({ istasyonsuz: '1', sayfa: '1', ara }).toString()}`),
    enabled: aranir,
  });
  // Adresten gelen emir listede olmayabilir (biten emir); adı ayrıntısından yazılır.
  const secili = useQuery({
    queryKey: anahtarlar.ayrinti(emirId ?? 0), queryFn: () => api.get<EmirAyrintiCevabi>(`/uretim-emirleri/${String(emirId)}`), enabled: emirId !== null,
  });
  const secenekler = new Map<string, AramaliSecenek>();
  if (secili.data !== undefined) secenekler.set(String(secili.data.emir.id), secenegi(secili.data.emir, secili.data.emir.durum === 'bitti' || secili.data.emir.durum === 'iptal'));
  for (const e of acik.data?.emirler ?? []) secenekler.set(String(e.id), secenegi(e, false));
  if (aranir) for (const e of biten.data?.satirlar ?? []) secenekler.set(String(e.id), secenegi(e, true));
  const durum = acik.isPending ? 'Emirler yükleniyor' : metin.trim().length >= EN_AZ_HARF && (metin.trim() !== ara || biten.isFetching) ? 'Biten emirlerde aranıyor'
    : aranir && biten.isError ? 'Biten emirler alınamadı' : metin === '' ? 'Biten emir için no ya da parça yazın' : null;
  return (
    <AramaliSecim etiket="Emir" secenekler={[...secenekler.values()]} deger={emirId === null ? '' : String(emirId)} sec={(d) => { sec(Number(d)); }} araDegisti={setMetin}
      yerTutucu="Emir seçin" araYerTutucu="Emir no ya da parça yazın" ek={durum === null ? undefined : <small role="status">{durum}</small>} />
  );
}
