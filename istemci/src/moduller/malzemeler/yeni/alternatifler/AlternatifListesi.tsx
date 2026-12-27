import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AlternatifListesiCevabi, AlternatifListesiSatiri, MuadilTuru } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { AramaKutusu, DurumKutusu, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useAdresAramasi } from '../../../../ortak/veri/adres-aramasi.ts';
import { TUR_ADI, yerMetni } from './tablo.ts';

// 4629: bütün alternatifler tek listede: malzemenin kendi alternatif kartları ve birden çok malzemeye bağlı ortak kartlar.
export const useAlternatifListesi = () => useQuery({
  queryKey: ['malzeme-alternatifleri', 'liste'] as const, queryFn: () => api.get<AlternatifListesiCevabi>('/malzeme-alternatifleri/liste'),
});

const TON: Record<MuadilTuru, RozetTonu> = { tam: 'tamam', ust: 'bilgi', sartli: 'uyari' };
const sayi = (v: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
export const NITELIK_ADI: Record<string, string> = {
  form: 'Form', kalite: 'Kalite', durum: 'Durum', standart: 'Standart', yuzey: 'Yüzey', islem: 'İşlem', tolerans: 'Tolerans',
  kimstd: 'Kimyasal standart', mekstd: 'Mekanik standart', olcustd: 'Ölçü standardı', kaplamastd: 'Kaplama standardı', ut: 'UT', sertifika: 'Sertifika',
  d: 'Çap', s: 'Anahtar ağzı', a: 'Genişlik', b: 'Kalınlık', t: 'Kalınlık', D: 'Dış çap', h: 'Yükseklik', l: 'Boy',
};

export function kabulParcalari(n: AlternatifListesiSatiri['nitelikler']): { ad: string; deger: string }[] {
  return n.map((x) => ({
    ad: NITELIK_ADI[x.nitelik] ?? x.nitelik,
    deger: x.degerler !== null ? x.degerler.join(', ')
      : x.kip === 'birebir' ? 'aynı'
        : x.kip === 'pay' ? `−${sayi(x.payAlt ?? 0)} / +${sayi(x.payUst ?? 0)} mm`
          : `${x.alt === null ? '…' : sayi(x.alt)} – ${x.ust === null ? '…' : sayi(x.ust)} mm`,
  }));
}

export function KabulOzeti({ n }: { n: AlternatifListesiSatiri['nitelikler'] }) {
  return (
    <span className="tc-altl-kabul">
      {kabulParcalari(n).map((p) => <span key={p.ad}><span className="tc-alt-soluk">{p.ad}</span> <span className="mono">{p.deger}</span></span>)}
    </span>
  );
}

function Malzeme({ s }: { s: AlternatifListesiSatiri }) {
  if (s.malzemeler.length === 0) return <span className="tc-alt-soluk">Bağlı malzeme yok</span>;
  const tek = s.malzemeler.length === 1 ? s.malzemeler[0]! : null;
  return (
    <span className="tc-kalt-hucre">
      <b className="mono">{tek ? tek.kod ?? `#${String(tek.no)}` : `${String(s.malzemeler.length)} malzeme`}</b>
      <span className="tc-alt-soluk">{tek ? tek.ad ?? '' : s.malzemeler.map((m) => m.kod ?? `#${String(m.no)}`).join(', ')}</span>
      {s.malzemeler.some((m) => !m.aktif) && <Rozet ton="pasif" gorunum="cizgi">{tek ? 'Pasif kart' : 'Pasif kart var'}</Rozet>}
    </span>
  );
}

const aranan = (s: AlternatifListesiSatiri) => [s.ad, ...s.malzemeler.flatMap((m) => [m.kod ?? '', m.ad ?? '']), ...s.nitelikler.flatMap((n) => n.degerler ?? [])]
  .join(' ').toLocaleLowerCase('tr');

// Satır seçimi çağıranındır: yazan kendi alternatif kartını formda açar, ortak kart Ortak kartlar görünümünü açar.
export function AlternatifListesi({ sec, ekle }: { sec: (s: AlternatifListesiSatiri) => void; ekle?: ReactNode }) {
  const liste = useAlternatifListesi();
  const [ara, araYaz] = useAdresAramasi('liste-ara');
  const bulunan = useMemo(() => {
    const s = ara.trim().toLocaleLowerCase('tr');
    const l = liste.data?.alternatifler ?? [];
    return s === '' ? l : l.filter((x) => aranan(x).includes(s));
  }, [ara, liste.data]);
  const sutunlar: Sutun<AlternatifListesiSatiri>[] = [
    { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (s) => <Malzeme s={s} />, csv: (s) => s.malzemeler.map((m) => m.kod ?? '').join(' ') },
    { anahtar: 'kabul', baslik: 'Yerine kabul edilen', kartta: true, kartTamSatir: true, hucre: (s) => <KabulOzeti n={s.nitelikler} />,
      csv: (s) => kabulParcalari(s.nitelikler).map((p) => `${p.ad} ${p.deger}`).join(' · ') },
    { anahtar: 'durum', baslik: 'Tür', kartRozet: true, hucre: (s) => <Rozet ton={TON[s.tur]}>{TUR_ADI[s.tur]}</Rozet>, csv: (s) => TUR_ADI[s.tur] },
    { anahtar: 'yer', baslik: 'Nerede', kartta: true, hucre: (s) => yerMetni(s.kullanimYerleri) },
    { anahtar: 'uyan', baslik: 'Uyan kart', kartta: true, hizala: 'sag', hucre: (s) => (s.uyanSayisi > 0 ? String(s.uyanSayisi)
      : <span className="tc-alt-soluk" title="Katalogda şimdilik bu tanıma uyan kart yok">0 · uyan yok</span>), csv: (s) => s.uyanSayisi },
  ];
  return (
    <section className="tc-alt-bolum" aria-label="Alternatifler">
      <div className="tc-altl-ust">
        <AramaKutusu etiket="Alternatif ara" deger={ara} degistir={araYaz} yerTutucu="Stok kodu, ad ya da kalite" />
        {ekle}
      </div>
      {liste.isPending ? <DurumKutusu durum="yukleniyor" /> : liste.isError ? <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} /> : (
        <Tablo
          etiket="Alternatifler" sutunlar={sutunlar} satirlar={bulunan} satirAnahtari={(s) => s.anahtar} satirSec={sec}
          bosMesaj={ara.trim() !== '' ? 'Aramaya uyan alternatif yok.' : ekle ? 'Henüz alternatif yok. Alternatif ekle ile bir malzemenin yerine hangi kalite, durum ve ölçünün kabul edildiğini yazın.' : 'Henüz alternatif yok.'}
        />
      )}
    </section>
  );
}
