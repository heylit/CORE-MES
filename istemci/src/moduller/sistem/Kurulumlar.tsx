import type { SurumlerCevabi } from '#paylasilan/sozlesme/sorun.ts';
import { DurumKutusu, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { gunluSaat } from './izleme-yorumu.ts';
import { useSurumler } from './sorun-sorgusu.ts';
import { surumAdi } from './sorun-yorumu.ts';
import './sistem-durumu.css';

type Satir = SurumlerCevabi['satirlar'][number];

const sutunlar = (calisan: string | null, simdi: number): readonly Sutun<Satir>[] => [
  {
    anahtar: 'surum', baslik: 'Sürüm', kirilmaz: true, csv: surumAdi,
    hucre: (s) => <span className="tc-izleme-surum"><span className="mono">{surumAdi(s)}</span>{s.commit === calisan && <Rozet ton="tamam">Çalışan</Rozet>}</span>,
  },
  { anahtar: 'an', baslik: 'İlk açılış', kartta: true, kirilmaz: true, hucre: (s) => gunluSaat(s.ilkAcilis, simdi), csv: (s) => s.ilkAcilis },
  { anahtar: 'yeni', baslik: 'Yeni sorun', kartta: true, hizala: 'sag', hucre: (s) => s.yeniSorun, csv: (s) => s.yeniSorun },
];

export function Kurulumlar({ simdi = Date.now() }: { simdi?: number }) {
  const q = useSurumler();
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" />;
  return (
    <div className="tc-izleme">
      <Tablo etiket="Kurulumlar" kip="kayit" sutunlar={sutunlar(q.data.calisan, simdi)} satirlar={q.data.satirlar} satirAnahtari={(s) => s.commit} bosMesaj="Henüz kurulum kaydı yok" />
      <p className="tc-sistem-soluk">Yeni sorun: o sürüm çalışırken ilk kez görülen sorun. Son {q.data.satirlar.length} kurulum gösterilir.</p>
    </div>
  );
}
