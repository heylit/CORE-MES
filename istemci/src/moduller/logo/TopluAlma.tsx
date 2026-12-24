import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LogoAynaAlCevabi, LogoAynaListesiCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { DurumKutusu, Dugme, MalzemeLogoTopluEkleme, Pencere, Rozet, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../ortak/veri/istek-kimligi.ts';
import { AYNA_TURU, kartYokMu, type LogoAynaSatiri } from './AynaSatiri.tsx';

// 4763 S5: seçili belgelerde toplu iş: senkron öncesi fişleri "CORE'a al" ve CORE'da olmayan malzemeleri ekle.
// Her belge ayrı istektir (içeriği Logo'dan okunur); biri alınamazsa ötekiler sürer, alınamayan nedeniyle listelenir.
export const TOPLU_ALMA_SINIRI = 50;
type Belge = Pick<LogoAynaListesiCevabi['satirlar'][number], 'logoKayitNo' | 'logoNo'>;
type Hal = 'acildi' | 'bekliyor' | 'alinamadi';
interface Sonuc { logoKayitNo: number; logoNo: string; hal: Hal; metin: string }
const HAL: Readonly<Record<Hal, { ton: RozetTonu; ad: string }>> = {
  acildi: { ton: 'tamam', ad: 'Açıldı' }, bekliyor: { ton: 'uyari', ad: 'Eksikli alındı' }, alinamadi: { ton: 'hata', ad: 'Alınamadı' },
};

// Sunucu olası eşleşmede (4515 R1) adayın numarasını hata ayrıntısında verir; kişi o numarayı onaylayınca yeniden gönderilir.
export function olasiEslesme(hata: unknown): string | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'CAKISMA') return null;
  const a = hata.govde.ayrinti;
  return typeof a === 'object' && a !== null && 'olasiEslesme' in a && typeof a.olasiEslesme === 'string' ? a.olasiEslesme : null;
}

export function TopluAlmaPenceresi({ tur, secili, kapat, bitti }: { tur: LogoOtomatikAlmaTuru; secili: readonly Belge[]; kapat: () => void; bitti: () => void }) {
  const { belge } = AYNA_TURU[tur];
  const alinacak = secili.slice(0, TOPLU_ALMA_SINIRI);
  const [sonuclar, sonuclarYaz] = useState<readonly Sonuc[]>([]);
  const [hal, halYaz] = useState<'soru' | 'suruyor' | 'bitti'>('soru');
  const dur = useRef(false);
  useEffect(() => () => { dur.current = true; }, []);
  const basla = async () => {
    dur.current = false;
    halYaz('suruyor');
    for (const b of alinacak) {
      if (dur.current) break;
      let s: Pick<Sonuc, 'hal' | 'metin'>;
      try {
        const c = await tekrarKorumaliGonder((deneme) => api.post<LogoAynaAlCevabi>(`/logo/ayna/${tur}/${String(b.logoKayitNo)}/al`, { onay: null }, deneme));
        s = c.coreId === null ? { hal: 'bekliyor', metin: [c.coreNo, ...c.nedenler].filter(Boolean).join(' · ') } : { hal: 'acildi', metin: c.coreNo ?? '' };
      } catch (h) {
        const aday = olasiEslesme(h);
        s = { hal: 'alinamadi', metin: aday === null ? hataIletisi(h, 'Alınamadı') : `${aday} ile aynı olabilir; satırındaki "CORE'a al" ile tek başına alın.` };
      }
      sonuclarYaz((l) => [...l, { logoKayitNo: b.logoKayitNo, logoNo: b.logoNo, ...s }]);
    }
    halYaz('bitti');
    bitti();
  };
  const sayi = (h: Hal): number => sonuclar.filter((s) => s.hal === h).length;
  return (
    <Pencere acik kapat={() => { dur.current = true; kapat(); }} baslik="Toplu CORE'a al" genis
      alt={hal === 'soru' ? (
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="download" onClick={() => { void basla(); }}>{`${String(alinacak.length)} belgeyi al`}</Dugme>
        </>
      ) : hal === 'suruyor' ? <Dugme simge="x" onClick={() => { dur.current = true; }}>Durdur</Dugme> : <Dugme tur="birincil" onClick={kapat}>Tamam</Dugme>}>
      <div className="tc-ayna-ayrinti">
        {hal === 'soru' ? (
          <>
            <p>{`${String(alinacak.length)} Logo belgesi sırayla CORE'a alınır; Logo'ya yazılmaz. Eksiği olan belge de alınır, eksiği giderilince ${belge} olur.`}</p>
            {secili.length > alinacak.length && <p>{`Tek seferde en çok ${String(TOPLU_ALMA_SINIRI)} belge alınır; kalan ${String(secili.length - alinacak.length)} belgeyi sonra seçin.`}</p>}
          </>
        ) : <p role="status">{`${String(sonuclar.length)} / ${String(alinacak.length)} belge${hal === 'bitti' && sonuclar.length < alinacak.length ? ', durduruldu' : ''}: ${String(sayi('acildi'))} açıldı, ${String(sayi('bekliyor'))} eksikli alındı, ${String(sayi('alinamadi'))} alınamadı.`}</p>}
        {sonuclar.length > 0 && (
          <div className="tc-ayna-kaydir">
            <table className="tc-ayna-satirlar">
              <thead><tr><th>Logo no</th><th>Sonuç</th><th>CORE no ya da neden</th></tr></thead>
              <tbody>{sonuclar.map((s) => (
                <tr key={s.logoKayitNo}><td data-baslik="Logo no">{s.logoNo}</td><td data-baslik="Sonuç"><Rozet ton={HAL[s.hal].ton}>{HAL[s.hal].ad}</Rozet></td><td data-baslik="CORE no ya da neden">{s.metin}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
    </Pencere>
  );
}

// Logo hizmet satırında malzeme kartı açılmaz (AynaKalemTablosu ile aynı kural).
const LOGO_HIZMET_SATIRI = 4;
export const eksikKodlar = (belgeler: readonly { satirlar: LogoAynaSatiri['satirlar'] }[]): string[] => [...new Set(belgeler.flatMap((b) => b.satirlar)
  .flatMap((k) => (kartYokMu(k.eksik) && k.kod !== null && k.satirTuru !== LOGO_HIZMET_SATIRI ? [k.kod] : [])))].sort((a, b) => a.localeCompare(b, 'tr'));

// Seçili satırlar: bekleyen belgenin kalemleri eldedir; açılmış siparişin Logo'da kalan satırları tek tek okunur.
export interface SeciliBelge { satirlar?: LogoAynaSatiri['satirlar'] | undefined; siparisId?: number | undefined }
export function TopluMalzemePenceresi({ tur, secili, kapat, bitti }: { tur: LogoOtomatikAlmaTuru; secili: readonly SeciliBelge[]; kapat: () => void; bitti: () => void }) {
  const istemci = useQueryClient();
  const [kodlar, kodlarYaz] = useState<string[] | null>(null);
  const [hata, hataYaz] = useState<unknown>(null);
  const [deneme, denemeYaz] = useState(0);
  useEffect(() => {
    let gecerli = true;
    void (async () => {
      const belgeler: { satirlar: LogoAynaSatiri['satirlar'] }[] = [];
      for (const s of secili) {
        if (s.satirlar !== undefined) { belgeler.push({ satirlar: s.satirlar }); continue; }
        if (s.siparisId === undefined || !gecerli) continue;
        const id = s.siparisId;
        const c = await istemci.fetchQuery({
          queryKey: ['logo', 'ayna', tur, 'siparis', id], queryFn: () => api.get<SiparisinLogoEksigiCevabi>(`/logo/ayna/${tur}/siparis/${String(id)}/eksik`),
        });
        belgeler.push({ satirlar: c.eksik?.satirlar ?? [] });
      }
      if (gecerli) kodlarYaz(eksikKodlar(belgeler));
    })().catch((h: unknown) => { if (gecerli) hataYaz(h); });
    return () => { gecerli = false; };
  // Seçim pencere açılırken belli olur ve açıkken değişmez.
  }, [deneme]);
  if (kodlar !== null && kodlar.length > 0) return <MalzemeLogoTopluEkleme kodlar={kodlar} kapat={kapat} bitti={bitti} />;
  return (
    <Pencere acik kapat={kapat} baslik="Malzemeleri ekle" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      {hata !== null ? <DurumKutusu durum="hata" mesaj="Seçili belgelerin eksikleri alınamadı" hata={hata} yenile={() => { hataYaz(null); denemeYaz((n) => n + 1); }} />
        : kodlar === null ? <DurumKutusu durum="yukleniyor" /> : <DurumKutusu durum="bos" mesaj="Seçili belgelerde CORE'da olmayan malzeme yok." />}
    </Pencere>
  );
}
