import type { TerminalKuraliSatiri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AcKapa, Dugme, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { gunAySaat } from '../cekirdek/bicim.ts';
import { useTerminalKurallari, useTerminalKuraliYaz } from '../../../uretim-emirleri/disari.ts';
import { KILITLI_TERMINAL_KURALLARI } from './kurallar-terminal.ts';
import './terminal-kurallari.css';

// 4213 (karar 1 A): Üretim Terminali başlatma ve bitirme engelleri. Her ayarlı kural bir satır; kip yönetici ve üretim müdürünce
// değişir (karar 3), ötekiler yalnız görür. Kaydı bozan engeller kilitli listede nedeniyle durur; anahtarı yoktur.
export function TerminalKurallari() {
  const sorgu = useTerminalKurallari();
  const yaz = useTerminalKuraliYaz();
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Kurallar okunuyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Terminal kuralları okunamadı" />;
  const { ayarlar, yazabilir } = sorgu.data;
  const kilitli = !yazabilir || yaz.isPending;
  const degistir = (satir: TerminalKuraliSatiri, deger: boolean | string) => { yaz.mutate({ satir, deger }); };
  return (
    <div className="tc-ay6-liste">
      {yazabilir ? null : <p className="tc-ay6-kilit"><Simge ad="lock" boyut="k" />Değiştirmek için terminal kuralı yetkisi gerekir (yönetici, üretim müdürü).</p>}
      {ayarlar.map((s) => <KuralSatiri key={s.ayar.anahtar} satir={s} kilitli={kilitli} yetkisiz={!yazabilir} degistir={degistir} />)}
      <details className="tc-tk-kilitli">
        <summary><Simge ad="lock" boyut="k" />Değişmeyen engeller ({String(KILITLI_TERMINAL_KURALLARI.length)})</summary>
        <ul>
          {KILITLI_TERMINAL_KURALLARI.map(([ad, neden]) => <li key={ad}><b>{ad}</b><small>{neden}</small></li>)}
        </ul>
      </details>
    </div>
  );
}

function KuralSatiri({ satir, kilitli, yetkisiz, degistir }: {
  satir: TerminalKuraliSatiri; kilitli: boolean; yetkisiz: boolean; degistir: (s: TerminalKuraliSatiri, d: boolean | string) => void;
}) {
  const { ayar } = satir;
  const son = satir.zaman === null ? null : `Son değiştiren: ${satir.guncelleyen ?? 'bilinmiyor'} · ${gunAySaat(Date.parse(satir.zaman))}`;
  const kisa = ayar.baslik.replace(/^Üretim Terminali: /, '');
  const baslik = (kisa[0] ?? '').toLocaleUpperCase('tr') + kisa.slice(1);
  return (
    <div className="tc-ay6-satir">
      <div className="tc-ay6-metin">
        <b>{baslik}</b>
        <small>{ayar.aciklama}</small>
        {son && <small>{son}</small>}
        {yetkisiz && ayar.tur === 'secim' && <small>Şu an: {ayar.secenekler.find((o) => o.deger === ayar.deger)?.etiket ?? 'bilinmiyor'}</small>}
      </div>
      {ayar.tur === 'boolean' && <AcKapa etiket={baslik} acik={ayar.deger === true} degistir={(v) => { degistir(satir, v); }} disabled={kilitli} />}
      {ayar.tur === 'secim' && (
        <div className="tc-tk-kip" role="group" aria-label={baslik}>
          {ayar.secenekler.map((o) => (
            <Dugme key={o.deger} tur={ayar.deger === o.deger ? 'birincil' : 'ikincil'} aria-pressed={ayar.deger === o.deger} disabled={kilitli}
              onClick={() => { if (ayar.deger !== o.deger) degistir(satir, o.deger); }}>{o.etiket}</Dugme>
          ))}
        </div>
      )}
    </div>
  );
}
