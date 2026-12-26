import { DurumKutusu, GitBaglantisi, Simge } from '../../ortak/arayuz/index.ts';
import { useOlculer, useZamaninda } from './izleme-sorgusu.ts';

const SAYI = new Intl.NumberFormat('tr-TR');
const YUZDE = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 0 });
const HEDEF_MS = 1000;

// Ölçüler (4625): hedefteki iki ölçü, son 7 gün. Veri yoksa sıfır değil "henüz ölçü yok"; taban ilk 4 hafta dolunca yazılır.
export function OlculerSekmesi() {
  const e = useOlculer();
  const z = useZamaninda();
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
        <OlcuKutusu simge="clock" baslik="1 sn altında açılan ekran" hukum={olculen.length === 0 ? '—' : `${SAYI.format(altinda)} / ${SAYI.format(olculen.length)}`} yorum={e.data === undefined ? '' : olculen.length === 0 ? 'Henüz ölçü yok' : `Ortancası ölçülen ${SAYI.format(olculen.length)} ekrandan`} />
        <OlcuKutusu simge="target" baslik="Plana göre zamanında" hukum={oran === null ? '—' : YUZDE.format(oran)} yorum={z.data === undefined ? '' : oran === null ? 'Henüz ölçü yok' : `${SAYI.format(z.data.zamaninda)} / ${SAYI.format(z.data.toplam)} emir`} />
      </dl>
      <p className="tc-sistem-soluk">Son 7 gün. Taban, ölçüm başladıktan sonraki ilk 4 haftanın değeridir; dolunca buraya yazılır. Önbellekten açılan ekran ortancaya girmez.</p>
      {e.isError && <DurumKutusu durum="hata" hata={e.error} yenile={() => { void e.refetch(); }} />}
      <GitBaglantisi to="/sistem/performans">Ekranların açılma süresi</GitBaglantisi>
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
