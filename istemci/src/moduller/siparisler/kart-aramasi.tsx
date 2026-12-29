import { useEffect, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MalzemeSecenegi, MalzemeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { useMalzemeLogoSecimi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { kodBicimi, type AramaSecenegi } from './AramaKutusu.tsx';
import { miktarMetni } from './gorunum.ts';
import { KART_ONAY_BEKLIYOR, kartSecimi, type SecilenKart } from './MalzemeSecici.tsx';

const TUR_ADI: Readonly<Record<string, string>> = { mamul: 'Mamul', yarimamul: 'Yarı mamul', ticari_mal: 'Ticari mal' };
const EN_AZ_HARF = 2;
const EN_COK_SONUC = 20;

// Tam kod, kendisini içeren çok sayıda kodun arasındaysa ilk sayfada olmayabilir (sunucu koda göre sıralar).
const EN_COK_SAYFA = 20;

// Çok satır yapıştırılınca aynı kod hem çözülür hem aranır; kısa süre içinde ikinci kez sorulmaz.
const TAZE_MS = 10_000;

const secenekleriAl = (ara: string, sayfa = 1) => api.get<MalzemeSecenekleriCevabi>(`/siparisler/malzeme-secenekleri${sorguMetni(sayfa === 1 ? { ara } : { ara, sayfa })}`);
export const ayniKod = (a: string | null | undefined, b: string): boolean => a != null && b.trim() !== '' && kodBicimi(a) === kodBicimi(b);

// 3438 a: yürürlükte olmayan revizyon seçilince ailenin yürürlükteki kartı aranır; bulunamazsa seçilen kart kalır.
export async function yururluktekiSecenek(m: MalzemeSecenegi, al: (ara: string) => Promise<MalzemeSecenekleriCevabi>): Promise<MalzemeSecenegi | null> {
  if (m.revizyon === null || m.revizyon.yururlukte) return null;
  const no = m.revizyon.yururluktekiNo;
  return (await al(m.revizyon.yururluktekiKodu)).satirlar.find((x) => x.no === no) ?? null;
}

const revizyonEki = (m: MalzemeSecenegi): string | null =>
  m.revizyon === null ? null : `${m.revizyon.etiket ?? 'Revizyon'}${m.revizyon.yururlukte ? '' : ' (yürürlükte değil)'}`;
const secenek = (m: MalzemeSecenegi): AramaSecenegi => ({
  anahtar: String(m.no), kod: m.kod, ad: m.ad ?? m.kod,
  ...(m.aciklamalar.length === 0 ? {} : { aciklama: m.aciklamalar.join(' · ') }),
  ek: [
    TUR_ADI[m.tur] ?? m.tur, m.birim, m.yerlilikOrani === null ? null : `%${miktarMetni(m.yerlilikOrani)} yerli`, revizyonEki(m),
    m.onayBekliyor === true ? KART_ONAY_BEKLIYOR : null,
  ].filter(Boolean).join(' · '),
});

interface Girdiler {
  metin: string;
  // Kutudaki metin aranmasın (seçili kartın kendi kodu ya da adı).
  aranmaz: boolean;
  kart: SecilenKart | null;
  // `eski`: seçilen kart yürürlükte değildi ve yerine yürürlükteki seçildi (3438 a).
  sec: (kart: SecilenKart, eski?: SecilenKart) => void;
  // Teklifte kart revizyonu yönlenmez; yalnız sipariş kalemi yürürlükteki revizyonu ister.
  yururluktekiniSec: boolean;
}
export interface KartAramasi {
  aranir: boolean;
  secenekler: AramaSecenegi[];
  bayat: boolean;
  durum: 'bos' | 'araniyor' | 'hata' | 'yok' | 'var';
  secimYap: (s: AramaSecenegi) => void;
  // Kodu tam eşleşen kartı seçer; açılan listeyi beklemez. Metin arada değiştiyse sonuç yok sayılır.
  koduSec: (kod: string, gecerli: () => boolean) => Promise<'secildi' | 'yok' | 'birden-cok' | 'gecersiz'>;
  logoBolumu: ReactNode;
  logoPenceresi: ReactNode;
}

// Kod ve ad kutularının ortak araması: CORE kartları, Logo bölümü (4515, 4555) ve seçimin sonrası.
export function useKartAramasi({ metin, aranmaz, kart, sec, yururluktekiniSec }: Girdiler): KartAramasi {
  const istemci = useQueryClient();
  const [ara, araYaz] = useState('');
  const aranacak = aranmaz ? '' : metin.trim();
  // Arama kapanınca eski metin hemen bırakılır: 300 ms içinde yeniden açılırsa önceki metin bir daha sorulmasın.
  if (aranacak === '' && ara !== '') araYaz('');
  useEffect(() => {
    const sayac = setTimeout(() => araYaz(aranacak), 300);
    return () => clearTimeout(sayac);
  }, [aranacak]);
  const aranir = ara.length >= EN_AZ_HARF && aranacak.length >= EN_AZ_HARF;
  const liste = useQuery({ queryKey: anahtarlar.malzemeArama(ara), queryFn: () => secenekleriAl(ara), enabled: aranir, staleTime: TAZE_MS, placeholderData: keepPreviousData });
  // Yanıt sonradan gelir: o anki kart ve geri çağırma kullanılır.
  const son = useRef({ kart, sec });
  son.current = { kart, sec };

  const kartiSec = (m: MalzemeSecenegi) => {
    const secilen = kartSecimi(m);
    son.current.sec(secilen);
    // Yürürlükteki kart form yeniden çizilmeden de gelebilir; seçim o ana kadar eski kart sayılmasın.
    son.current.kart = secilen;
    if (!yururluktekiniSec) return;
    void yururluktekiSecenek(m, (a) => istemci.fetchQuery({ queryKey: anahtarlar.malzemeArama(a), queryFn: () => secenekleriAl(a) }))
      .then((y) => { if (y !== null && son.current.kart?.no === secilen.no) son.current.sec(kartSecimi(y), secilen); })
      .catch(() => undefined);
  };
  const logo = useMalzemeLogoSecimi({
    alindiSonra: (k) => {
      void istemci.fetchQuery({ queryKey: anahtarlar.malzemeArama(k.kod), queryFn: () => secenekleriAl(k.kod), staleTime: 0 })
        .then((c) => {
          // CORE stok kodu Logo kodundan farklı olabilir (Logo kodu eski kod olarak aranır): aynı kod yoksa tek onay bekleyen kart seçilir.
          const bekleyenler = c.satirlar.filter((x) => x.onayBekliyor === true);
          const m = c.satirlar.find((x) => x.kod === k.kod) ?? (bekleyenler.length === 1 ? bekleyenler[0] : undefined);
          if (m !== undefined) kartiSec(m);
        })
        .catch(() => undefined);
    },
  });
  const satirlar = aranir ? (liste.data?.satirlar ?? []).slice(0, EN_COK_SONUC) : [];
  return {
    aranir,
    secenekler: satirlar.map(secenek),
    bayat: aranir && (aranacak !== ara || liste.isPlaceholderData),
    durum: !aranir ? 'bos' : liste.isError ? 'hata' : liste.isPending ? 'araniyor' : satirlar.length === 0 ? 'yok' : 'var',
    secimYap: (s) => { const m = satirlar.find((x) => String(x.no) === s.anahtar); if (m !== undefined) kartiSec(m); },
    koduSec: async (kod, gecerli) => {
      const k = kod.trim();
      const uyanlar: MalzemeSecenegi[] = [];
      for (let sayfa = 1; sayfa <= EN_COK_SAYFA; sayfa += 1) {
        const c = sayfa === 1 ? await istemci.fetchQuery({ queryKey: anahtarlar.malzemeArama(k), queryFn: () => secenekleriAl(k), staleTime: TAZE_MS }) : await secenekleriAl(k, sayfa);
        uyanlar.push(...c.satirlar.filter((x) => ayniKod(x.kod, k)));
        if (!gecerli()) return 'gecersiz';
        if (uyanlar.length > 0 || c.satirlar.length === 0 || c.toplam === null || sayfa * c.sayfaBoyu >= c.toplam) break;
      }
      // Aynı kodda kullanımdaki kart ile onay bekleyen Logo taslağı varsa kullanımdaki seçilir; yine birden çoksa seçim kişinindir.
      const aktif = uyanlar.filter((x) => x.onayBekliyor !== true);
      const aday = aktif.length > 0 ? aktif : uyanlar;
      if (aday.length > 1) return 'birden-cok';
      if (aday[0] === undefined) return 'yok';
      kartiSec(aday[0]);
      return 'secildi';
    },
    logoBolumu: aranir ? logo.bolum(ara) : null,
    logoPenceresi: logo.pencere,
  };
}
