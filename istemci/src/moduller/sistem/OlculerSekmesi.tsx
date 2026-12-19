import type { EkranAcilisSatiri } from '#paylasilan/sozlesme/saglik.ts';
import { DurumKutusu, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { Kompakt } from './Kompakt.tsx';
import { useOlculer, useZamaninda } from './izleme-sorgusu.ts';

const SAYI = new Intl.NumberFormat('tr-TR');
const YUZDE = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 0 });
const HEDEF_MS = 1000;
const sn = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} sn`);
const terkHata = (r: EkranAcilisSatiri) => r.terk + r.hata + r.zamanAsimi;

// Ölçüler (4625): hedefteki iki ölçü, son 7 gün. Veri yoksa sıfır değil "henüz ölçü yok"; taban ilk 4 hafta dolunca yazılır.
export function OlculerSekmesi() {
  const e = useOlculer();
  const z = useZamaninda();
  const sutunlar: readonly Sutun<EkranAcilisSatiri>[] = [
    { anahtar: 'rota', baslik: 'Ekran', hucre: (r) => r.rota, mono: true },
    { anahtar: 'ortanca', baslik: 'Ortanca', hucre: (r) => sn(r.ortancaMs), hizala: 'sag', kirilmaz: true },
    { anahtar: 'p75', baslik: 'P75', hucre: (r) => sn(r.p75Ms), hizala: 'sag', kirilmaz: true },
    { anahtar: 'tamam', baslik: 'Açılış', hucre: (r) => SAYI.format(r.tamam), hizala: 'sag' },
    { anahtar: 'onbellek', baslik: 'Önbellekten', hucre: (r) => SAYI.format(r.onbellek), hizala: 'sag' },
    { anahtar: 'terk', baslik: 'Terk, hata', hucre: (r) => SAYI.format(terkHata(r)), hizala: 'sag', kirilmaz: true },
  ];
  const ekran = (() => {
    if (e.isPending) return <DurumKutusu durum="yukleniyor" />;
    if (e.isError) return <DurumKutusu durum="hata" hata={e.error} yenile={() => { void e.refetch(); }} />;
    const s = e.data.ekranAcilis;
    if (s.length === 0) return <p role="status">Henüz ölçü yok.</p>;
    return (
      <>
        <div className="tc-izleme-genis"><Tablo etiket="Ekran açılış süresi" sutunlar={sutunlar} satirlar={s} satirAnahtari={(r) => r.rota} /></div>
        <div className="tc-izleme-dar"><Kompakt etiket="Ekran açılış süresi" satirlar={s.map((r) => ({
          anahtar: r.rota, baslik: r.rota, ozet: [['Ortanca', sn(r.ortancaMs)], ['P75', sn(r.p75Ms)], ['Açılış', SAYI.format(r.tamam)], ['Önbellekten', SAYI.format(r.onbellek)], ['Terk, hata', SAYI.format(terkHata(r))]],
        }))} /></div>
      </>
    );
  })();
  const zamaninda = (() => {
    if (z.isPending) return <DurumKutusu durum="yukleniyor" />;
    if (z.isError) return <DurumKutusu durum="hata" hata={z.error} yenile={() => { void z.refetch(); }} />;
    const d = z.data;
    if (d.oran === null) return <p role="status">Henüz ölçü yok: son {d.gun} günde biten emir yok.</p>;
    return (
      <dl className="tc-sistem-liste">
        <dt>Zamanında / biten emir</dt><dd>{SAYI.format(d.zamaninda)} / {SAYI.format(d.toplam)}</dd>
        <dt>Gecikme payı</dt><dd>{SAYI.format(d.toleransDk / 60)} saat</dd>
        <dt>Planı olmayan emir</dt><dd>{SAYI.format(d.plansiz)}</dd>
        <dt>Ölçülemeyen</dt><dd>{SAYI.format(d.olculemeyen)}</dd>
      </dl>
    );
  })();
  const olculen = (e.data?.ekranAcilis ?? []).filter((r) => r.ortancaMs !== null);
  const altinda = olculen.filter((r) => (r.ortancaMs ?? 0) < HEDEF_MS).length;
  const oran = z.data?.oran ?? null;
  return (
    <div className="tc-izleme-bolumler">
      <dl className="tc-sistem-saglik" aria-label="Ölçü özeti">
        <OlcuKutusu simge="clock" baslik="1 sn altında açılan ekran" hukum={olculen.length === 0 ? '—' : `${SAYI.format(altinda)} / ${SAYI.format(olculen.length)}`} yorum={`Ortancası ölçülen ${SAYI.format(olculen.length)} ekrandan`} />
        <OlcuKutusu simge="target" baslik="Plana göre zamanında" hukum={oran === null ? '—' : YUZDE.format(oran)} yorum={z.data === undefined ? '' : oran === null ? 'Henüz ölçü yok' : `${SAYI.format(z.data.zamaninda)} / ${SAYI.format(z.data.toplam)} emir`} />
      </dl>
      <p className="tc-sistem-soluk">Son 7 gün. Taban, ölçüm başladıktan sonraki ilk 4 haftanın değeridir; dolunca buraya yazılır. Önbellekten açılan ekran ortancaya girmez.</p>
      <section aria-labelledby="tc-izleme-olcu-ekran">
        <h3 id="tc-izleme-olcu-ekran" className="tc-sistem-baslik">Ekran açılış süresi</h3>
        {ekran}
      </section>
      <section aria-labelledby="tc-izleme-olcu-zamaninda">
        <h3 id="tc-izleme-olcu-zamaninda" className="tc-sistem-baslik">Plana göre zamanında biten iş emri</h3>
        {zamaninda}
      </section>
    </div>
  );
}

function OlcuKutusu({ simge, baslik, hukum, yorum }: { simge: 'clock' | 'target'; baslik: string; hukum: string; yorum: string }) {
  return (
    <div className="tc-sistem-saglik-kutu">
      <dt><Simge ad={simge} boyut="k" />{baslik}</dt>
      <dd className="tc-sistem-saglik-hukum">{hukum}</dd>
      <dd className="tc-sistem-saglik-yorum">{yorum}</dd>
    </div>
  );
}
