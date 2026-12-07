import { useState } from 'react';
import type { AlismaGecisiSatiri, TerminalKuraliSatiri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { AcKapa, Dugme, DurumKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import { gunAySaat } from '../cekirdek/bicim.ts';
import { alismaKipiAcik, useAlismaGecisleri, useTerminalKurallari, useTerminalKuraliYaz } from '../../../uretim-emirleri/disari.ts';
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
  const alisma = alismaKipiAcik(sorgu.data);
  const kilitli = !yazabilir || yaz.isPending;
  const degistir = (satir: TerminalKuraliSatiri, deger: boolean | string) => { yaz.mutate({ satir, deger }); };
  return (
    <div className="tc-ay6-liste">
      {yazabilir ? null : <p className="tc-ay6-kilit"><Simge ad="lock" boyut="k" />Değiştirmek için terminal kuralı yetkisi gerekir (yönetici, üretim müdürü).</p>}
      {ayarlar.map((s) => <KuralSatiri key={s.ayar.anahtar} satir={s} kilitli={kilitli} yetkisiz={!yazabilir} degistir={degistir} />)}
      <details className="tc-tk-kilitli">
        <summary><Simge ad="lock" boyut="k" />Değişmeyen engeller ({String(KILITLI_TERMINAL_KURALLARI.length)})</summary>
        <ul>
          {KILITLI_TERMINAL_KURALLARI.map(([ad, neden, alismada]) => <li key={ad}><b>{ad}</b><small>{neden}</small>{alismada && alisma ? <small className="tc-tk-alismada">{alismada}</small> : null}</li>)}
        </ul>
      </details>
      <AlismaGecisleri />
    </div>
  );
}

const ALISMA_KURALI_ADI: Record<AlismaGecisiSatiri['kural'], string> = {
  'kapsam-disi': 'Kapsam dışı istasyon', 'yetkinlik-yok': 'İstasyon yetkinliği yok', 'makine-yetkinligi-yok': 'Makine yetkinliği yok',
  'makine-secilmeli': 'Makine seçilmedi', 'durusta-sayim': 'Duruşta sayım', 'muayene-belgesi': 'Muayene belgesi eksik', 'kisi-karti': 'Kişi kartı okutulmadı',
};

// 4271 madde 3: alışma kipinde geçilen engeller kişi, iş ve kuralla listelenir; kip kapansa da kayıt kalır.
function AlismaGecisleri() {
  const [sayfa, sayfaYaz] = useState<number | null>(null);
  const [acik, acikYaz] = useState(false);
  const q = useAlismaGecisleri(sayfa, acik);
  return (
    <details className="tc-tk-kilitli tc-tk-alisma" onToggle={(e) => { acikYaz(e.currentTarget.open); }}>
      <summary><Simge ad="list" boyut="k" />Alışma kipinde geçilenler</summary>
      {!acik ? null : q.isPending ? <DurumKutusu durum="yukleniyor" mesaj="Geçişler okunuyor" />
        : q.isError ? <DurumKutusu durum="hata" mesaj="Geçişler okunamadı" />
        : q.data.satirlar.length === 0 ? <p className="tc-tk-bos">Alışma kipinde geçilen engel yok.</p>
        : (
          <>
            <ul>
              {q.data.satirlar.map((r) => (
                <li key={r.id}>
                  <b>{ALISMA_KURALI_ADI[r.kural]}</b>
                  <small>{[r.kisi ?? 'Kişi bilinmiyor', r.emirNo === null ? null : `${r.emirNo}${r.opNo === null ? '' : ` · Op ${String(r.opNo)}`}`, gunAySaat(Date.parse(r.zaman))].filter(Boolean).join(' · ')}</small>
                  {r.ayrinti ? <small>{r.ayrinti}</small> : null}
                </li>
              ))}
            </ul>
            <div className="tc-tk-sayfa">
              {sayfa === null ? null : <Dugme tur="ikincil" onClick={() => { sayfaYaz(null); }}>En yeniler</Dugme>}
              {q.data.onceki === null ? null : <Dugme tur="ikincil" onClick={() => { sayfaYaz(q.data.onceki); }}>Daha eski</Dugme>}
            </div>
          </>
        )}
    </details>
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
