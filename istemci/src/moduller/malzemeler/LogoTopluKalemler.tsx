import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LogoDurumuCevabi, LogoGecisCevabi, LogoTopluCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { DurumKutusu, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { TUR_ADLARI } from './LogoGonderimi.tsx';
import { logoKartiBul, logoKartiHataMetni } from './LogoKalemEylemleri.tsx';
import { LOGO_GECIS_ANAHTARI, SonucPenceresi, TopluPencere, topluAtlamaNedeni, type Satir } from './LogoMalzemeGecisi.tsx';

// 4763 S5: Logo'dan gelen belgelerde CORE'da kartı olmayan malzemeleri birlikte ekle. Kodlar sırayla Logo'da aranır, bulunanlar geçiş
// sayfasının toplu alma penceresinde önizlenir ve onaylanınca taslak açılır; bulunamayan nedeniyle yazılır, ötekileri durdurmaz.
export const TOPLU_KALEM_SINIRI = 50;
// Geçiş listesinin `kayitlar` süzgecinin sınırı.
const KAYIT_DILIMI = 20;

async function satirlariOku(nolar: readonly number[]): Promise<Satir[]> {
  const hepsi: Satir[] = [];
  for (let i = 0; i < nolar.length; i += KAYIT_DILIMI) {
    const c = await api.get<LogoGecisCevabi>(`/malzeme-logo-gecisi?${new URLSearchParams({ kayitlar: nolar.slice(i, i + KAYIT_DILIMI).join(',') }).toString()}`);
    hepsi.push(...c.kartlar);
  }
  return hepsi;
}

export function LogoTopluKalemler({ kodlar, kapat, bitti }: { kodlar: readonly string[]; kapat: () => void; bitti?: () => void }) {
  const istemci = useQueryClient();
  const aranan = kodlar.slice(0, TOPLU_KALEM_SINIRI);
  const [bakilan, bakilanYaz] = useState(0);
  const [bulunamayan, bulunamayanYaz] = useState<readonly { kod: string; neden: string }[]>([]);
  const [satirlar, satirlarYaz] = useState<readonly Satir[] | null>(null);
  const [hata, hataYaz] = useState<unknown>(null);
  const [sonuc, sonucYaz] = useState<LogoTopluCevabi | null>(null);
  const [deneme, denemeYaz] = useState(0);
  const durum = useQuery({ queryKey: ['malzemeler', 'logo-durumu'], queryFn: () => api.get<LogoDurumuCevabi>('/malzeme-logo-durumu') });
  useEffect(() => {
    let gecerli = true;
    void (async () => {
      const nolar: number[] = [];
      const yok: { kod: string; neden: string }[] = [];
      for (const [i, kod] of aranan.entries()) {
        if (!gecerli) return;
        bakilanYaz(i + 1);
        try {
          nolar.push((await logoKartiBul(kod)).logoKayitNo);
        } catch (e) {
          yok.push({ kod, neden: logoKartiHataMetni(e) });
        }
      }
      const okunan = await satirlariOku(nolar);
      if (!gecerli) return;
      bulunamayanYaz(yok);
      satirlarYaz(okunan);
    })().catch((e: unknown) => { if (gecerli) hataYaz(e); });
    return () => { gecerli = false; };
  // Kodlar pencere açılırken belli olur ve açıkken değişmez.
  }, [deneme]);
  const tazele = async () => {
    await istemci.invalidateQueries({ queryKey: ['malzemeler', 'logo-secici'] });
    await istemci.invalidateQueries({ queryKey: LOGO_GECIS_ANAHTARI });
    bitti?.();
  };
  if (sonuc !== null) return <SonucPenceresi sonuc={sonuc} kapat={kapat} geriAlindi={async () => { await tazele(); kapat(); }} />;
  if (satirlar === null) {
    return (
      <Pencere acik kapat={kapat} baslik="Malzemeleri ekle" alt={<Dugme onClick={kapat}>Vazgeç</Dugme>}>
        {hata === null
          ? <DurumKutusu durum="yukleniyor" mesaj={`${String(bakilan)} / ${String(aranan.length)} malzeme Logo'da aranıyor. Logo yavaşsa birkaç dakika sürebilir.`} />
          : <DurumKutusu durum="hata" mesaj="Logo kartları alınamadı" hata={hata} yenile={() => { hataYaz(null); denemeYaz((n) => n + 1); }} />}
      </Pencere>
    );
  }
  const uygun = satirlar.filter((s) => s.topluAlinir);
  const disarida = [...bulunamayan, ...satirlar.filter((s) => !s.topluAlinir).map((s) => ({ kod: s.kod, neden: topluAtlamaNedeni('al', s) }))];
  return (
    <TopluPencere tur="al" secili={uygun} turAdlari={TUR_ADLARI} karsiliklar={durum.data?.karsiliklar ?? []} kapat={kapat}
      bitti={async (s) => { sonucYaz(s); await tazele(); }}
      onizleme={(
        <>
          {uygun.length > 0 && (
            <ul className="tc-lg-on-sonuc" aria-label="Eklenecek malzemeler">
              {uygun.map((s) => <li key={s.logoKayitNo}><span className="tc-lg-kod">{s.kod}</span> {[s.ad, s.birimSeti].filter(Boolean).join(' · ')}</li>)}
            </ul>
          )}
          {disarida.length > 0 && (
            <ul className="tc-lg-on-sonuc" aria-label="Eklenemeyecek malzemeler">
              {disarida.map((b) => <li key={b.kod}><span className="tc-lg-kod">{b.kod}</span> {b.neden}</li>)}
            </ul>
          )}
          {kodlar.length > aranan.length && <p className="tc-lg-not">{`Tek seferde en çok ${String(TOPLU_KALEM_SINIRI)} malzeme; kalan ${String(kodlar.length - aranan.length)} malzemeyi sonra ekleyin.`}</p>}
        </>
      )} />
  );
}
