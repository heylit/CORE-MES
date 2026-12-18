import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { DepolarCevabi, LogoAmbarCevabi, LogoAmbarGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Bant, Dugme, DurumKutusu, Kart, Tablo, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { hataMetni, korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';

type Depo = DepolarCevabi['depolar'][number];

// 4604 (S1 A): ekranda tek depo vardır; Logo'daki ambar karşılığı bölüm başına arkadaki depo kaydında durur ve yalnız burada yazılır.
// Ambarı boş bölüm ANA'nın ambarını kullanır (Risk M1). Stoklu bölümde değişim durmaz; sunucu uyarı döner, bildirimde kalır.
function AmbarHucresi({ depo, yazabilir }: { depo: Depo; yazabilir: boolean }) {
  const { bildir } = useBildirim();
  const [deger, setDeger] = useState(depo.logoAmbarNo === null ? '' : String(depo.logoAmbarNo));
  const { komut } = useStokKomutu(async (g: LogoAmbarGovdesi) => {
    const c = await korumaliPost<LogoAmbarCevabi>(`/stok/depolar/${depo.id}/logo-ambar`, g);
    if (c.uyari !== null) bildir('uyari', c.uyari, { sure: 15_000 });
    return c;
  }, 'Logo ambarı kaydedildi.');
  if (!yazabilir) return <span>{depo.logoAmbarNo ?? 'ANA ambarı'}</span>;
  const yeni = deger.trim() === '' ? null : Number(deger);
  const gecerli = yeni === null || (Number.isInteger(yeni) && yeni >= 0);
  return (
    // Etiket satırda tekrar yazılmaz (sütun başlığı söyler); ekran okuyucu bölüm koduyla okur.
    <span className="tc-stok-ambar">
      <input className="tc-alan-kutu" aria-label={`${depo.kod} Logo ambar no`} inputMode="numeric" value={deger} placeholder="ANA ambarı" onChange={(e) => setDeger(e.target.value)} />
      <Dugme simge="check" yukleniyor={komut.isPending} disabled={!gecerli || yeni === depo.logoAmbarNo} onClick={() => komut.mutate({ ambarNo: yeni })}>Kaydet</Dugme>
    </span>
  );
}

export function LogoAmbarlari() {
  const yazabilir = useIslem('stok.harita-yaz');
  const d = useQuery({ queryKey: anahtarlar.depolar, queryFn: () => api.get<DepolarCevabi>('/stok/depolar') });
  return (
    <Kart baslik="Bölüm Logo ambarları">
      <Bant ton="bilgi">Ambar atanmamış bölüm ANA ambarını kullanır. Stoklu bölümün ambarı değişince Logo'da transfer fişi elle yapılır.</Bant>
      {d.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(d.error)} yenile={() => void d.refetch()} /> : (
        <Tablo etiket="Bölüm Logo ambarları" satirlar={d.data?.depolar ?? []} satirAnahtari={(x) => x.id} mesgul={d.isPending}
          sutunlar={[
            { anahtar: 'kod', baslik: 'Bölüm', mono: true, hucre: (x) => x.kod },
            { anahtar: 'ad', baslik: 'Ad', hucre: (x) => x.ad },
            { anahtar: 'logo', baslik: 'Logo ambar no', kartTamSatir: true, hucre: (x) => <AmbarHucresi key={`${x.id}-${x.logoAmbarNo ?? ''}`} depo={x} yazabilir={yazabilir} /> },
          ]} />
      )}
    </Kart>
  );
}
