import type { Ayrinti } from '#paylasilan/sozlesme/saglik.ts';
import { AcilirBolum, DurumKutusu, Kart, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { bakimSatirlari, type BakimSatiri } from './bakim.ts';
import { gunluSaat } from './izleme-yorumu.ts';
import { useSistemSagligi } from './saglik-sorgusu.ts';
import { IsTablosu, TeknikAyrintilar } from './TeknikAyrintilar.tsx';
import './sistem-durumu.css';

const TAZELEME_MS = 60_000;

const sutunlar = (simdi: number): readonly Sutun<BakimSatiri>[] => [
  { anahtar: 'ad', baslik: 'İş', hucre: (s) => <b>{s.ad}</b>, csv: (s) => s.ad },
  { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (s) => <Rozet ton={s.ton satisfies RozetTonu}>{s.durum}</Rozet>, csv: (s) => s.durum },
  { anahtar: 'son', baslik: 'Son', kartta: true, kirilmaz: true, hucre: (s) => (s.son === null ? '—' : gunluSaat(s.son, simdi)), csv: (s) => s.son },
  {
    anahtar: 'yap', baslik: 'Ne yapmalı', kartta: true, csv: (s) => [s.ayrinti, s.yap].filter((x) => x !== null).join(' '),
    hucre: (s) => <div className="tc-sistem-yap">{s.yap ?? 'Bir şey yapmayın'}{s.ayrinti !== null && <small>{s.ayrinti}</small>}</div>,
  },
];

function Icerik({ ayrinti, saglikli, simdi }: { ayrinti: Ayrinti; saglikli: boolean; simdi: number }) {
  return (
    <>
      <Tablo etiket="Bakım işleri" kip="kayit" sutunlar={sutunlar(simdi)} satirlar={bakimSatirlari(ayrinti)} satirAnahtari={(s) => s.anahtar} serit={(s) => s.ton} />
      <Kart><IsTablosu isler={ayrinti.isler} /></Kart>
      <AcilirBolum baslik="Teknik ayrıntılar"><TeknikAyrintilar ayrinti={ayrinti} saglikli={saglikli} /></AcilirBolum>
    </>
  );
}

export function BakimIsleri({ simdi = Date.now() }: { simdi?: number }) {
  const s = useSistemSagligi(TAZELEME_MS);
  if (s.ayrinti === null) return <DurumKutusu durum="bos" mesaj="Bu bölümü görme yetkiniz yok." />;
  if (s.ayrinti.isError) return <DurumKutusu durum="hata" hata={s.ayrinti.error} yenile={s.yenile} />;
  // Veritabanı satırı herkese açık yoklamadan gelir; o cevap gelmeden "sorun var" yazılmaz.
  if (s.ayrinti.data === undefined || s.saglikli === null) return <DurumKutusu durum="yukleniyor" />;
  return <div className="tc-izleme"><Icerik ayrinti={s.ayrinti.data} saglikli={s.saglikli} simdi={simdi} /></div>;
}
