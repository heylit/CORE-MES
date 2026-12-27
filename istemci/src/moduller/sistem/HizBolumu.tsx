import { useState } from 'react';
import type { HizSatiri, PerformansCevabi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import { Bant, DurumKutusu, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { FARK_TONU, HIZ_ACIKLAMASI, farkMetni, satirAdi, satirKimligi, sureYaz, surumYaz } from './hiz-yorumu.ts';
import { usePerformans } from './hiz-sorgusu.ts';
import { HizPenceresi } from './HizPenceresi.tsx';
import { gunluSaat } from './izleme-yorumu.ts';
import { sayiMetni } from './performans.ts';
import './sistem-durumu.css';
import './sorun.css';

const SAYFA_BOYU = 50;
const SUZGECLER = ['hepsi', 'yavas', 'hizli'] as const;
type Suzgec = (typeof SUZGECLER)[number];

function sutunlar(tur: PerformansTuru): readonly Sutun<HizSatiri>[] {
  const ekran = tur === 'ekran';
  return [
    {
      anahtar: 'ad', baslik: ekran ? 'Ekran' : 'Uç', csv: (s) => (ekran ? s.yol : satirAdi(s)),
      hucre: (s) => (ekran ? <span className="tc-sorun-iki"><b>{satirAdi(s)}</b><small className="mono">{s.yol}</small></span> : <span className="mono">{satirAdi(s)}</span>),
    },
    { anahtar: 'fark', baslik: 'Fark', kartta: true, kirilmaz: true, hucre: (s) => <Rozet ton={FARK_TONU[s.fark]}>{farkMetni(s)}</Rozet>, csv: (s) => farkMetni(s) },
    { anahtar: 'bu', baslik: 'Bu sürüm', kartta: true, hizala: 'sag', kirilmaz: true, hucre: (s) => sureYaz(s.bu.sureMs), csv: (s) => s.bu.sureMs },
    { anahtar: 'onceki', baslik: 'Önceki sürüm', kartta: true, hizala: 'sag', kirilmaz: true, hucre: (s) => sureYaz(s.onceki?.sureMs), csv: (s) => s.onceki?.sureMs ?? null },
    ...(ekran ? [] : [{
      anahtar: 'sorgu', baslik: 'Sorgu / istek', hizala: 'sag', hucre: (s: HizSatiri) => (s.bu.sorguIstekBasina === null ? '—' : sayiMetni(s.bu.sorguIstekBasina)), csv: (s: HizSatiri) => s.bu.sorguIstekBasina,
    } as const]),
    { anahtar: 'sayi', baslik: ekran ? 'Açılış' : 'İstek', kartta: true, hizala: 'sag', hucre: (s) => sayiMetni(s.bu.sayi), csv: (s) => s.bu.sayi },
    { anahtar: 'hata', baslik: 'Hata', kartta: true, hizala: 'sag', hucre: (s) => sayiMetni(s.bu.hata), csv: (s) => s.bu.hata },
  ];
}

function Karsilastirma({ v, simdi }: { v: PerformansCevabi; simdi: number }) {
  if (v.calisan === null) return <Bant ton="bilgi" rol="note" baslik="Bu sürümde henüz ölçü yok">Uygulama kullanıldıkça birkaç dakika içinde dolar.</Bant>;
  const bu = <><b>{surumYaz(v.calisan)}</b> ({gunluSaat(v.calisan.ilkOlcum, simdi)} saatinden beri)</>;
  return v.onceki === null
    ? <p>Çalışan sürüm {bu}. Karşılaştırılacak önceki sürüm yok; fark sonraki kurulumdan sonra yazılır.</p>
    : <p>Çalışan sürüm {bu}, önceki sürüm <b>{surumYaz(v.onceki)}</b> ile yan yana.</p>;
}

function Liste({ tur, v, simdi }: { tur: PerformansTuru; v: PerformansCevabi; simdi: number }) {
  const [ara, araYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [sayfa, sayfaYaz] = useState(1);
  const [secili, seciliYaz] = useState<HizSatiri | null>(null);
  const aranan = ara.trim().toLocaleLowerCase('tr');
  const say = (f: Suzgec) => v.satirlar.filter((s) => s.fark === f).length;
  const uyan = v.satirlar.filter((s) => (suzgec === 'hepsi' || s.fark === suzgec) && `${satirAdi(s)} ${s.yol}`.toLocaleLowerCase('tr').includes(aranan));
  return (
    <div className="tc-sorunlar">
      <div>
        <Karsilastirma v={v} simdi={simdi} />
        <p className="tc-sistem-soluk">{HIZ_ACIKLAMASI[tur]} İki sürümde de en az {tur === 'ekran' ? '30 açılış' : '100 istek'} yoksa fark yazılmaz.</p>
      </div>
      <Tablo
        etiket={tur === 'ekran' ? 'Ekranların hızı' : 'Uçların hızı'} kip="kayit" sutunlar={sutunlar(tur)} satirAnahtari={satirKimligi} satirSec={seciliYaz}
        satirlar={uyan.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU)} serit={(s) => FARK_TONU[s.fark]}
        bosMesaj={v.satirlar.length === 0 ? 'Henüz ölçü yok' : aranan !== '' ? 'Aramaya uyan kayıt yok' : suzgec === 'yavas' ? 'Yavaşlayan yok' : 'Hızlanan yok'}
        arac={{
          arama: { deger: ara, degistir: (d) => { araYaz(d); sayfaYaz(1); }, yerTutucu: tur === 'ekran' ? 'Ekran ara' : 'Uç ara' },
          suzgec: {
            etiket: 'Fark', secili: suzgec, sec: (d) => { suzgecYaz(d as Suzgec); sayfaYaz(1); },
            secenekler: [{ deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'yavas', baslik: `Yavaşlayan ${String(say('yavas'))}` }, { deger: 'hizli', baslik: `Hızlanan ${String(say('hizli'))}` }],
          },
          csv: { ad: tur === 'ekran' ? 'ekran-hizi' : 'uc-hizi', satirlar: uyan },
        }}
        sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: uyan.length, degistir: sayfaYaz }}
      />
      {secili !== null && <HizPenceresi tur={tur} satir={secili} kapat={() => { seciliYaz(null); }} simdi={simdi} />}
    </div>
  );
}

// Ekranların ya da uçların hızı, çalışan sürüm öncekiyle yan yana (5110 D5).
export function HizBolumu({ tur, simdi = Date.now() }: { tur: PerformansTuru; simdi?: number }) {
  const q = usePerformans(tur);
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />;
  return q.data === undefined ? <DurumKutusu durum="yukleniyor" /> : <Liste tur={tur} v={q.data} simdi={simdi} />;
}
