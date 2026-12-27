import { useState } from 'react';
import { Dugme, KilitliSutunNotu, Rozet, SayfaBasligi, Tablo, YETKI_ADI, type Sutun } from '../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { matStats, type MatStats } from '../merkez/calc.ts';
import { unlinkedItems } from '../merkez/memory.ts';
import { S, V, settings } from '../merkez/store.ts';
import type { Material } from '../merkez/tipler.ts';
import { eylemCalistir, go } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, money, nf1, norm, numIn } from '../merkez/util.ts';
import { render } from '../merkez/views.ts';
import { useSaIzgara } from './izgara.tsx';

// 3906 b: satın alma kataloğu Malzeme Kataloğu'nun ızgarasıyla; veri ve işlemler merkezindir (pencereler merkezin eylemleriyle açılır).
interface Satir { m: Material; st: MatStats; tedarikci: number }
const degistir = (f: () => void) => { f(); render(); };
const tekKaynak = (s: Satir) => s.st.count >= 1 && s.tedarikci <= 1;
const degisimMetni = (p: number | null) => (p === null ? '' : `${p > 0 ? '+' : ''}${nf1.format(p)}%`);
const varsayilanSira = (a: Satir, b: Satir) => (b.st.quotes - a.st.quotes) || a.m.name.localeCompare(b.m.name, 'tr');
const DEGER: Record<string, (s: Satir) => string | number> = {
  kod: (s) => s.m.code || '', ad: (s) => norm(s.m.name), kategori: (s) => norm(s.m.category || ''), alim: (s) => s.st.count,
  son: (s) => s.st.last?.unitTRY ?? -1, degisim: (s) => s.st.change ?? -Infinity, teklif: (s) => s.tedarikci,
  risk: (s) => (tekKaynak(s) ? 0 : 1),
};

export function Malzemeler() {
  const [ara, araYaz] = useAdresAramasi();
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const kilit = fiyatKilitli();
  const hepsi = Object.values(S.materials);
  const q = norm(ara.trim());
  const kategoriler = [...new Set([...(settings().categories || []), ...hepsi.map((m) => m.category).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'tr'));
  const liste = hepsi
    .filter((m) => !q || norm([m.code, m.name, m.category, m.spec, ...(m.aliases || [])].join(' ')).includes(q))
    .filter((m) => !V.mcat || (m.category || '') === V.mcat)
    .map((m): Satir => { const st = matStats(m.id); return { m, st, tedarikci: st.suppliers.length }; })
    .sort((a, b) => {
      const d = siralama ? DEGER[siralama.alan] : undefined;
      if (!siralama || !d) return varsayilanSira(a, b);
      const x = d(a), y = d(b);
      const f = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'tr');
      return (siralama.yon === 'azalan' ? -f : f) || varsayilanSira(a, b);
    });
  const bagsiz = unlinkedItems().length;

  const tumSutunlar: Sutun<Satir>[] = [
    { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, sirala: true, sabit: 'sol', hucre: (s) => s.m.code || '–', csv: (s) => s.m.code || '' },
    {
      anahtar: 'ad', baslik: 'Malzeme', sirala: true, kes: true, kartta: true, csv: (s) => s.m.name,
      hucre: (s) => <span className="sa-ekran-govde"><b>{s.m.name}</b>{s.m.spec && <small>{s.m.spec}</small>}</span>,
    },
    { anahtar: 'kategori', baslik: 'Kategori', sirala: true, hucre: (s) => s.m.category || '–', csv: (s) => s.m.category || '' },
    {
      anahtar: 'alim', baslik: 'Alım', hizala: 'sag', sirala: true, csv: (s) => s.st.count,
      hucre: (s) => <span className="sa-ekran-govde sa-ekran-sag"><span>{s.st.count}</span>{s.st.qty > 0 && <small>{`${numIn(s.st.qty)} ${s.m.unit || ''}`}</small>}</span>,
    },
    {
      anahtar: 'son', baslik: 'Son alış (birim)', hizala: 'sag', kirilmaz: true, sirala: true, csv: (s) => s.st.last?.unitTRY ?? '',
      hucre: (s) => (s.st.last
        ? <span className="sa-ekran-govde sa-ekran-sag"><b>{money(s.st.last.unitTRY)}</b><small>{`${s.st.last.supplier}, ${fmtDate(s.st.last.date)}`}</small></span>
        : 'alım yok'),
    },
    {
      anahtar: 'degisim', baslik: 'İlk alışa göre', hizala: 'sag', kirilmaz: true, sirala: true, csv: (s) => degisimMetni(s.st.change),
      hucre: (s) => (s.st.change === null ? '–' : <Rozet ton={s.st.change > 1 ? 'uyari' : s.st.change < -1 ? 'tamam' : 'pasif'}>{degisimMetni(s.st.change)}</Rozet>),
    },
    { anahtar: 'teklif', baslik: 'Teklif veren', hizala: 'sag', sirala: true, hucre: (s) => s.tedarikci, csv: (s) => s.tedarikci },
    { anahtar: 'risk', baslik: 'Risk', kirilmaz: true, sirala: true, kartRozet: true, hucre: (s) => (tekKaynak(s) ? <Rozet ton="uyari">tek kaynak</Rozet> : ''), csv: (s) => (tekKaynak(s) ? 'tek kaynak' : '') },
  ];
  // Fiyat görmeyen okuyucuda fiyat sütunları çizilmez; üstte tek kilit notu durur (Talepler gibi).
  const sutunlar = tumSutunlar.filter((x) => !(kilit && (x.anahtar === 'son' || x.anahtar === 'degisim')));
  const izgara = useSaIzgara('satin-alma-malzemeler', sutunlar, {
    simdiki: () => ({ mq: ara, mcat: V.mcat, siralama }),
    uygula: (d) => {
      if (typeof d.mq === 'string') araYaz(d.mq);
      if (typeof d.mcat === 'string') degistir(() => { V.mcat = d.mcat as string; });
      const s = d.siralama as Partial<Siralama> | null | undefined;
      siralamaYaz(s && typeof s.alan === 'string' && (s.yon === 'artan' || s.yon === 'azalan') ? { alan: s.alan, yon: s.yon } : null);
    },
  });
  const gorunen = izgara.suz(liste);
  return (
    <div className="sa-ekran sa-ekran-malzemeler">
      <SayfaBasligi
        baslik="Malzemeler" simge="box"
        alt="Her kalemin fiyat geçmişi ve teklif veren tedarikçileri. Katalog kalemi bir malzeme kartına bağlıdır."
        birincil={{ etiket: 'Kataloğa ekle', simge: 'plus', yap: () => { eylemCalistir('new-material'); } }}
      />
      {kilit && <KilitliSutunNotu ne="Fiyat sütunları" yetki={YETKI_ADI.satinAlmaFiyati} />}
      {bagsiz > 0 && (
        <p className="sa-ekran-not sa-ekran-bagsiz" data-sa-bagsiz="">
          {`Taleplerde katalogla eşleşmemiş ${bagsiz} kalem var. Karta bağlayınca fiyat geçmişine katılırlar.`}
          <Dugme simge="layers" onClick={() => { eylemCalistir('link-items'); }}>Kataloğa bağla</Dugme>
        </p>
      )}
      <Tablo
        kip="kaydir" izgara={izgara.izgara} etiket="Malzemeler" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(s) => s.m.id}
        satirSec={(s) => { go('material', s.m.id); }}
        bosMesaj={hepsi.length ? 'Bu süzgece uyan malzeme yok.' : 'Katalog boş. Sık aldığınız malzemelerin kartlarını Kataloğa ekle ile ekleyin.'}
        siralama={siralama} siralamaDegistir={siralamaYaz}
        arac={{
          arama: { deger: ara, degistir: araYaz, etiket: 'Malzeme ara', yerTutucu: 'Kod, ad, kategori' },
          suzgec: {
            etiket: 'Kategori', secili: V.mcat, sec: (v) => degistir(() => { V.mcat = v; }),
            secenekler: [{ deger: '', baslik: 'Tüm kategoriler' }, ...kategoriler.map((k) => ({ deger: k, baslik: k }))],
          },
          ...izgara.arac,
        }}
      />
    </div>
  );
}
