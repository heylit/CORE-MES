import { DurumKutusu } from '../../ortak/arayuz/index.ts';
import { useOlculer } from './izleme-sorgusu.ts';

// Ölçüler (4625): hedefteki ölçülerin sistemden okunan değeri. Ekran açılış süresi ve plana göre zamanında biten iş emri oranı
// sonraki dilimlerde dolar; veri yoksa sıfır değil "henüz ölçü yok" yazılır.
export function OlculerSekmesi() {
  const q = useOlculer();
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />;
  const d = q.data;
  return (
    <div className="tc-izleme-bolumler">
      <section aria-labelledby="tc-izleme-olcu-ekran">
        <h3 id="tc-izleme-olcu-ekran" className="tc-sistem-baslik">Ekran açılış süresi</h3>
        {d.ekranAcilis.length === 0 ? <p>Henüz ölçü yok.</p> : null}
      </section>
      <section aria-labelledby="tc-izleme-olcu-zamaninda">
        <h3 id="tc-izleme-olcu-zamaninda" className="tc-sistem-baslik">Plana göre zamanında biten iş emri</h3>
        <p>Henüz ölçü yok.</p>
      </section>
    </div>
  );
}
