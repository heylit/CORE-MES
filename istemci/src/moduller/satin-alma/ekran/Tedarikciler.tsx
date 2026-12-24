import { useState } from 'react';
import { KilitliSutunNotu, Rozet, SayfaBasligi, Tablo, YETKI_ADI, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { EMPTY_STATS, perfScore, supplierStats, type SupplierStat } from '../merkez/calc.ts';
import { SUP_STATUS } from '../merkez/constants.ts';
import { S, V } from '../merkez/store.ts';
import type { Supplier, SupplierStatus } from '../merkez/tipler.ts';
import { eylemCalistir, go } from '../merkez/ui.ts';
import { fiyatKilitli, nf0, nf1, norm, parseNum, pct, short } from '../merkez/util.ts';
import { render } from '../merkez/views.ts';
import { useSaIzgara } from './izgara.tsx';

// 3906 b: tedarikçi karnesi Malzeme Kataloğu'nun ızgarasıyla; sayılar merkezin karnesinden (supplierStats), işlemler merkezin eylemleriyle.
interface Satir { s: Supplier; st: SupplierStat; p: number | null }
const degistir = (f: () => void) => { f(); render(); };
const DURUM_TONU: Record<SupplierStatus, RozetTonu> = { approved: 'tamam', trial: 'bilgi', suspended: 'hata', unregistered: 'pasif' };
const durumAdi = (s: Supplier) => s.kaliteDurumu ?? SUP_STATUS[s.status];
const yer = (s: Supplier) => [(s.categories || []).join(', '), s.city].filter(Boolean).join(', ');
function puan(s: Supplier): number | null {
  const r = parseNum(s.rating);
  return r === null || r < 1 || r > 5 ? null : Math.round(r);
}
const uzaklikMetni = (st: SupplierStat) => (st.avgGap === null ? '' : st.avgGap < 0.5 ? 'genelde en iyi' : `+${pct(st.avgGap, 1)}`);
const varsayilanSira = (a: Satir, b: Satir) => (b.st.spendTRY - a.st.spendTRY) || (b.st.quotes - a.st.quotes) || a.s.name.localeCompare(b.s.name, 'tr');
const DEGER: Record<string, (s: Satir) => string | number> = {
  ad: (s) => norm(s.s.name), perf: (s) => s.p ?? -1, teklif: (s) => s.st.quotes, cevap: (s) => s.st.responseRate ?? -1,
  uzaklik: (s) => s.st.avgGap ?? Infinity, zamaninda: (s) => s.st.onTimeRate ?? -1, kalite: (s) => s.st.qualityRate ?? -1, harcama: (s) => s.st.spendTRY,
  durum: (s) => durumAdi(s.s),
};

export function Tedarikciler() {
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const kilit = fiyatKilitli();
  const karne = supplierStats();
  const hepsi = Object.values(S.suppliers);
  const q = norm(V.sq.trim());
  const liste = hepsi
    .filter((s) => !q || norm([s.name, (s.categories || []).join(' '), s.contact, s.city].join(' ')).includes(q))
    .map((s): Satir => ({ s, st: karne[s.id] ?? EMPTY_STATS, p: perfScore(s.id) }))
    .sort((a, b) => {
      const d = siralama ? DEGER[siralama.alan] : undefined;
      if (!siralama || !d) return varsayilanSira(a, b);
      const x = d(a), y = d(b);
      const f = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'tr');
      return (siralama.yon === 'azalan' ? -f : f) || varsayilanSira(a, b);
    });

  const tumSutunlar: Sutun<Satir>[] = [
    {
      anahtar: 'ad', baslik: 'Tedarikçi', sirala: true, kes: true, sabit: 'sol', csv: (x) => x.s.name,
      hucre: (x) => <span className="sa-ekran-govde"><b>{x.s.name}</b>{yer(x.s) && <small>{yer(x.s)}</small>}</span>,
    },
    {
      anahtar: 'durum', baslik: 'Kalite onayı', kirilmaz: true, sirala: true, kartRozet: true, csv: (x) => durumAdi(x.s),
      hucre: (x) => <Rozet ton={DURUM_TONU[x.s.status] ?? 'pasif'}>{durumAdi(x.s)}</Rozet>,
    },
    {
      anahtar: 'perf', baslik: 'Performans', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, csv: (x) => x.p ?? '',
      hucre: (x) => {
        const n = puan(x.s);
        return (
          <span className="sa-ekran-govde sa-ekran-sag">
            <b>{x.p === null ? '–' : nf0.format(x.p)}</b>
            <small aria-label={n === null ? 'puan yok' : `puanınız ${n} / 5`}>{n === null ? 'puan yok' : `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`}</small>
          </span>
        );
      },
    },
    { anahtar: 'teklif', baslik: 'Teklif / seçildi', hizala: 'sag', sirala: true, hucre: (x) => `${x.st.quotes} / ${x.st.wins}`, csv: (x) => `${x.st.quotes} / ${x.st.wins}` },
    {
      anahtar: 'cevap', baslik: 'Cevap oranı', hizala: 'sag', sirala: true, csv: (x) => (x.st.asked ? pct(x.st.responseRate) : ''),
      hucre: (x) => (x.st.asked
        ? <span className="sa-ekran-govde sa-ekran-sag"><span>{pct(x.st.responseRate)}</span>{x.st.avgResp !== null && <small>{`ort. ${nf1.format(x.st.avgResp)} gün`}</small>}</span>
        : '–'),
    },
    {
      anahtar: 'uzaklik', baslik: 'En iyiye uzaklık', hizala: 'sag', kirilmaz: true, sirala: true, csv: (x) => uzaklikMetni(x.st),
      hucre: (x) => (x.st.avgGap === null ? '–' : x.st.avgGap < 0.5 ? <Rozet ton="tamam">genelde en iyi</Rozet> : uzaklikMetni(x.st)),
    },
    {
      anahtar: 'zamaninda', baslik: 'Zamanında', hizala: 'sag', sirala: true, csv: (x) => (x.st.deliveries ? pct(x.st.onTimeRate) : ''),
      hucre: (x) => (x.st.deliveries
        ? <span className="sa-ekran-govde sa-ekran-sag"><span>{pct(x.st.onTimeRate)}</span><small>{`${x.st.onTime}/${x.st.deliveries}`}</small></span>
        : '–'),
    },
    { anahtar: 'kalite', baslik: 'Kalite', hizala: 'sag', sirala: true, hucre: (x) => (x.st.qualityN ? pct(x.st.qualityRate) : '–'), csv: (x) => (x.st.qualityN ? pct(x.st.qualityRate) : '') },
    { anahtar: 'harcama', baslik: 'Harcama', hizala: 'sag', kirilmaz: true, sirala: true, hucre: (x) => (x.st.spendTRY ? short(x.st.spendTRY) : '–'), csv: (x) => x.st.spendTRY || '' },
  ];
  const sutunlar = tumSutunlar.filter((x) => !(kilit && x.anahtar === 'harcama'));
  const izgara = useSaIzgara('satin-alma-tedarikciler', sutunlar, {
    simdiki: () => ({ sq: V.sq, siralama }),
    uygula: (d) => {
      if (typeof d.sq === 'string') degistir(() => { V.sq = d.sq as string; });
      const s = d.siralama as Partial<Siralama> | null | undefined;
      siralamaYaz(s && typeof s.alan === 'string' && (s.yon === 'artan' || s.yon === 'azalan') ? { alan: s.alan, yon: s.yon } : null);
    },
  });
  const gorunen = izgara.suz(liste);
  return (
    <div className="sa-ekran sa-ekran-tedarikciler">
      <SayfaBasligi
        baslik="Tedarikçiler" simge="building"
        alt="Karne her tedarikçinin geçmişinden hesaplanır: cevap oranı, en iyi teklife uzaklık, zamanında teslim ve kalite."
        birincil={{ etiket: 'Tedarikçi ekle', simge: 'plus', yap: () => { eylemCalistir('new-supplier'); } }}
      />
      {kilit && <KilitliSutunNotu ne="Harcama sütunu" yetki={YETKI_ADI.satinAlmaFiyati} />}
      <Tablo
        kip="kaydir" izgara={izgara.izgara} etiket="Tedarikçiler" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(x) => x.s.id}
        satirSec={(x) => { go('supplier', x.s.id); }}
        bosMesaj={hepsi.length ? 'Bu aramaya uyan tedarikçi yok.' : 'Tedarikçi listesi boş. Firma, Müşteriler ve Tedarikçiler kaydından Tedarikçi ekle ile seçilir.'}
        siralama={siralama} siralamaDegistir={siralamaYaz}
        arac={{
          arama: { deger: V.sq, degistir: (v) => degistir(() => { V.sq = v; }), etiket: 'Tedarikçi ara', yerTutucu: 'Firma, kategori, şehir' },
          sag: izgara.araclar,
        }}
      />
    </div>
  );
}
