import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DENEME_PENCERELERI, type DenemePenceresi } from '#paylasilan/sozlesme/tezgah-deneme-sabitleri.ts';
import type { TezgahSayimYazimiCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { DurumKutusu, Sekmeler } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { YOK } from './gosterim.ts';

// Hesap bölümleri (kart 3811) yalnız okur; aynı menüdeki Makine terminali ise gerçek kayıt yazar (4289). Not ikisini de söyler, yoksa
// deneme yaptığını sanan kişi ayarı etkisiz sanır.
export const HESAP_NOTU = 'Bu sayfa tezgâh verisiyle hesap yapar; üretim emrine, duruşa ve stoğa kendisi yazmaz.';
export const YAZIM_NOTU: Readonly<Record<TezgahSayimYazimiCevabi['kip'], string>> = {
  kapali: 'Sayım yazımı kapalı: tezgâh adedi üretim emrine geçmez. Makine terminalinde girilen fire, duruş ve bitir yine gerçek kayıttır.',
  onayla: 'Makine terminalinde gerçek kayıt yazılır: tezgâh adedi, operatör “Sayımı onayla” deyince üretim emrine geçer.',
  dogrudan: 'Makine terminalinde gerçek kayıt yazılır: tezgâh adedi onay beklemeden, kendiliğinden üretim emrine geçer.',
};

export function DenemeNotu() {
  const yazim = useQuery({ queryKey: ['tezgah-baglantisi', 'deneme', 'sayim-yazimi'], queryFn: () => api.get<TezgahSayimYazimiCevabi>('/tezgah-baglantisi/deneme/sayim-yazimi') });
  return <p className="tc-tzb-not">{HESAP_NOTU}{yazim.data && ` ${YAZIM_NOTU[yazim.data.kip]}`}</p>;
}

const PENCERE_ADI: Record<DenemePenceresi, string> = { bugun: 'Bugün', dun: 'Dün', 'yedi-gun': 'Son 7 gün' };

export function usePencere(): [DenemePenceresi, (p: DenemePenceresi) => void] {
  const [arama, aramaYaz] = useSearchParams();
  const p = arama.get('pencere');
  const secili = (DENEME_PENCERELERI as readonly string[]).includes(p ?? '') ? (p as DenemePenceresi) : 'bugun';
  return [secili, (yeni) => aramaYaz((a) => { a.set('pencere', yeni); return a; }, { replace: true })];
}

export function PencereSecimi({ secili, sec }: { secili: DenemePenceresi; sec: (p: DenemePenceresi) => void }) {
  return <Sekmeler etiket="Pencere" sekmeler={DENEME_PENCERELERI.map((a) => ({ anahtar: a, baslik: PENCERE_ADI[a] }))} secili={secili} sec={sec} />;
}

export function useDeneme<T>(bolum: string, pencere: DenemePenceresi) {
  return useQuery({
    queryKey: ['tezgah-baglantisi', 'deneme', bolum, pencere],
    queryFn: () => api.get<T>(`/tezgah-baglantisi/deneme/${bolum}?pencere=${pencere}`),
  });
}

export function SorguDurumu({ sorgu, baslik }: { sorgu: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown }; baslik: string }) {
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, `${baslik} alınamadı`)} yenile={() => { void sorgu.refetch(); }} />;
  return null;
}

// Bölümün hesaplayamadığı kısımlar: veri uydurulmaz, nedeni yazar.
export function Eksikler({ eksikler }: { eksikler: readonly string[] }) {
  if (eksikler.length === 0) return null;
  return (
    <ul className="tc-tzb-eksikler" aria-label="Eksik bilgiler">
      {eksikler.map((e) => <li key={e}>{e}</li>)}
    </ul>
  );
}

// Kod, tezgâh adı ve süre ortadan bölünmez; sığmazsa bütün olarak alt satıra iner.
export function Kirilmaz({ children }: { children: ReactNode }) {
  return <span className="tc-tzb-kirilmaz">{children}</span>;
}

export const makineMetni = (m: { kod: string } | null, cihaz: string): string => (m === null ? `${cihaz} (eşlenmedi)` : `${m.kod} · ${cihaz}`);

const TAM = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
const ORAN = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
export const adetMetni = (n: number | null): string => (n === null ? YOK : TAM.format(n));
export const oranMetni = (n: number | null): string => (n === null ? YOK : `%${ORAN.format(n * 100)}`);
export const yuzdeFarkMetni = (n: number | null): string => (n === null ? YOK : `${n > 0 ? '+' : ''}%${ORAN.format(n)}`);
export function sureMetni(sn: number | null): string {
  if (sn === null) return YOK;
  if (sn < 60) return `${TAM.format(sn)} sn`;
  const dk = Math.round(sn / 60);
  return dk < 60 ? `${dk} dk` : `${Math.floor(dk / 60)} sa ${dk % 60} dk`;
}
