// Taleplerim'de kaleme basınca açılan yan pencere: üstte kalemin hangi adımda olduğu ve ne zaman geleceği, altta talebin ayrıntısı
// (kalemler, çizim, Düzenle ya da Güncelleme talebi aç, alternatif izni). Fiyat, teklif ve tedarikçi yok; sözleşme göndermez.
import { useRef, type ReactNode } from 'react';
import { AsamaSeridi, BilgiListesi, Pencere, Rozet } from '../../../ortak/arayuz/index.ts';
import { NEREDE_ADIMLARI, miktarMetni, type KalemSatiri } from './nerede.ts';
import { gunYaz } from './ortak.ts';

export function Beklenen({ n }: { n: KalemSatiri['n'] }) {
  if (n.beklenen === null) return <span className="sa-talep-not">—</span>;
  return (
    <span className="sa-talep-kalem-hucre">
      <span>{gunYaz(n.beklenen)}</span>
      {n.gecGun !== null && <span className="sa-talep-gecikti">+{n.gecGun} gün</span>}
      {n.pay > 1 && <span className="sa-talep-not" title="En geç payın günü">{n.pay} firmada</span>}
    </span>
  );
}

export const istenenGun = (s: KalemSatiri): string | null => s.k.ihtiyacTarihi ?? s.t.ihtiyacTarihi ?? null;
export const miktarYaz = (k: KalemSatiri['k']): string => (k.miktar === null ? '—' : `${miktarMetni(k.miktar)} ${k.birim}`);

function KalemOzeti({ s }: { s: KalemSatiri }) {
  const sira = s.n.sira;
  return (
    <section className="sa-kalem-pencere-ozet" aria-label="Kalem nerede">
      <p className="sa-talep-not">{s.t.no} · {s.t.baslik}</p>
      {sira === null
        ? <p className="sa-talep-not"><Rozet ton="pasif">İptal</Rozet> Talep iptal edildi.</p>
        : <AsamaSeridi etiket="Kalemin adımları" asamalar={NEREDE_ADIMLARI} sira={sira} bilgi={NEREDE_ADIMLARI.map((_, i) => (i === sira ? s.n.metin : null))} />}
      <BilgiListesi satirlar={[
        ['Miktar', miktarYaz(s.k)],
        ['İstenen gün', gunYaz(istenenGun(s))],
        ['Beklenen geliş', <Beklenen key="b" n={s.n} />],
        ['Üretim emri', s.k.uretimEmriNo ?? s.t.uretimEmriNo ?? null],
      ]} />
    </section>
  );
}

export function TalepKalemPenceresi({ satir, kapat, children }: { satir: KalemSatiri | null; kapat: () => void; children: ReactNode }) {
  // Kapanırken başlık son açık kalemin adıyla kalır; Pencere gövdeyi kendisi saklar.
  const son = useRef(satir);
  if (satir) son.current = satir;
  const s = satir ?? son.current;
  return (
    <Pencere acik={satir !== null} kapat={kapat} baslik={s?.k.ad ?? ''} tur="yan">
      {s && (
        <div className="sa-kalem-pencere">
          <KalemOzeti s={s} />
          <h3>Talep ayrıntısı</h3>
          {children}
        </div>
      )}
    </Pencere>
  );
}
