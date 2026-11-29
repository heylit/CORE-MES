import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { KmKontrolAsamasi, KmNumunePlani, KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { Dugme, Pencere, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import type { RotaOperasyonu } from './gruplar.ts';
import {
  ASAMALAR, asamaAdi, kontrolGovdesi, kontrolPlaniKur, kontrolTaslagiDegisti, kontrolTaslagiKur, type KontrolSatiri, type KontrolTaslagi,
} from './kontrol-plani.ts';
import { useKontrolTablosunuYaz } from './veri.ts';

// Kontrol planı (3848-3, APQP alt aracı): balon, grup ataması, matris ve numune planından AIAG biçimli tablo. Burada yazılan yalnız
// aşama (prototip, ön seri, seri) ve balon başına tepki planıdır; kalite onayı olan yazar. Yazdır yalnız tabloyu basar.
// Tepki metni kullanıcı metnidir: yalnız metin olarak basılır (React kaçırır), HTML olarak yorumlanmaz.
const BASKI_SINIFI = 'km-st-kp-baskida';
const OLCUM_YOK = 'Ölçüm tanımlı değil';

const satirMetni = (l: readonly string[]): string => l.join('; ');
const sinifRozeti = (s: KontrolSatiri) => (s.sinif === null ? '—' : <Rozet ton={s.sinif === 'SC' ? 'uyari' : 'hata'}>{s.sinif}</Rozet>);

export function KontrolPlani({ acik, kapat, resim, rota, planlar, duzenler }: {
  acik: boolean; kapat: () => void; resim: KmResim; rota: readonly RotaOperasyonu[]; planlar: readonly KmNumunePlani[]; duzenler: boolean;
}) {
  const { bildir } = useBildirim();
  const yaz = useKontrolTablosunuYaz();
  const satirlar = useMemo(() => kontrolPlaniKur(resim, rota, planlar), [resim, rota, planlar]);
  const [taslak, taslakYaz] = useState<KontrolTaslagi | null>(null);
  const duzenlenebilir = duzenler && resim.eski !== true;
  useEffect(() => {
    const bitti = () => { document.body.classList.remove(BASKI_SINIFI); };
    window.addEventListener('afterprint', bitti);
    return () => { window.removeEventListener('afterprint', bitti); bitti(); };
  }, []);
  const yazdir = () => { document.body.classList.add(BASKI_SINIFI); window.print(); };

  const kaydet = () => {
    if (taslak === null) return;
    yaz.mutate({ resim, govde: kontrolGovdesi(resim, taslak) }, {
      onSuccess: () => { taslakYaz(null); bildir('tamam', 'Kontrol planı kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Kontrol planı kaydedilemedi.')); },
    });
  };

  const sutunlar: Sutun<KontrolSatiri>[] = [
    { anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, hucre: (s) => `${String(s.no)} · ${s.olcu}${s.tur ? ` (${s.tur})` : ''}` },
    { anahtar: 'sinif', baslik: 'Sınıf', kartta: true, hucre: sinifRozeti, csv: (s) => s.sinif ?? '' },
    { anahtar: 'tolerans', baslik: 'Tolerans', kartta: true, hucre: (s) => s.tolerans || '—' },
    { anahtar: 'olusturan', baslik: 'Oluşturan op', kartta: true, hucre: (s) => s.olusturan ?? '—' },
    {
      anahtar: 'kontrol', baslik: 'Kontrol eden op', kartta: true, kartTamSatir: true, csv: (s) => satirMetni(s.kontrolEden),
      hucre: (s) => (s.kontrolEden.length ? <span className="km-st-kp-uzun">{satirMetni(s.kontrolEden)}</span> : <Rozet ton="uyari">Atanmamış</Rozet>),
    },
    { anahtar: 'olcum', baslik: 'Ölçüm yöntemi', kartta: true, hucre: (s) => <span className={s.olcum ? 'km-st-kp-uzun' : 'km-st-kp-uzun km-st-soluk'}>{s.olcum ?? OLCUM_YOK}</span>, csv: (s) => s.olcum ?? OLCUM_YOK },
    { anahtar: 'numune', baslik: 'Numune (adet · sıklık)', kartta: true, kartTamSatir: true, hucre: (s) => <span className="km-st-kp-uzun km-st-kp-genis">{s.numune.length ? satirMetni(s.numune) : '—'}</span>, csv: (s) => satirMetni(s.numune) },
    { anahtar: 'tepki', baslik: 'Tepki planı', kartta: true, kartTamSatir: true, hucre: (s) => <span className="km-st-kp-uzun km-st-kp-genis">{s.tepki ?? '—'}</span>, csv: (s) => s.tepki ?? '' },
  ];
  const taslakSutunlari: Sutun<KontrolSatiri>[] = [
    { anahtar: 'no', baslik: 'Karakteristik', hucre: (s) => `${String(s.no)} · ${s.olcu}` },
    {
      anahtar: 'tepki', baslik: 'Tepki planı', kartTamSatir: true, csv: false,
      hucre: (s) => (
        <textarea className="tc-alan-kutu tc-alan-cok km-st-kp-tepki" rows={4} maxLength={300} aria-label={`Balon ${String(s.no)} tepki planı`}
          disabled={yaz.isPending} value={taslak?.tepkiler[s.no] ?? ''}
          onChange={(e) => { const v = e.target.value; taslakYaz((t) => (t === null ? t : { ...t, tepkiler: { ...t.tepkiler, [s.no]: v } })); }} />
      ),
    },
  ];

  const degisen = taslak !== null && kontrolTaslagiDegisti(resim, taslak);
  const alt = taslak !== null
    ? <><Dugme tur="ikincil" simge="x" disabled={yaz.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
      <Dugme simge="check" disabled={!degisen || yaz.isPending} onClick={kaydet}>Kaydet</Dugme></>
    : <><Dugme tur="ikincil" simge="printer" onClick={yazdir}>Yazdır</Dugme>
      {duzenlenebilir ? <Dugme simge="edit" onClick={() => { taslakYaz(kontrolTaslagiKur(resim)); }}>Aşama ve tepki planını düzenle</Dugme> : null}</>;
  const baslik = `${resim.ad}${resim.revizyon ? ` · Rev ${resim.revizyon}` : ''}`;

  return (
    <Pencere acik={acik} kapat={kapat} baslik="Kontrol planı" tur="yan" genis alt={alt}>
      <div className="km-st-cmm km-st-kp">
        <p className="km-st-soluk">
          {baslik} · {String(satirlar.length)} karakteristik · Aşama: {asamaAdi(resim.kontrolAsamasi)}.
          {' '}Ölçü, alet ve sıklık balondan; kontrol eden op grup atamasından; numune op’un numune planından gelir.
        </p>
        {resim.eski ? <p className="km-st-soluk">Eski revizyon salt okunur; güncel revizyonda düzenlenir.</p> : null}
        {taslak !== null ? (
          <>
            <Secim etiket="Aşama" bosSecenek="Aşama seçilmedi" disabled={yaz.isPending} value={taslak.asama ?? ''}
              secenekler={ASAMALAR.map((a) => ({ deger: a.deger, baslik: a.ad }))}
              onChange={(e) => { const v = e.target.value; taslakYaz((t) => (t === null ? t : { ...t, asama: v === '' ? null : v as KmKontrolAsamasi })); }} />
            <Tablo etiket="Tepki planı" kip="kayit" sutunlar={taslakSutunlari} satirlar={satirlar} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok." />
          </>
        ) : (
          <Tablo etiket="Kontrol planı" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.no} bosMesaj="Resimde balon yok."
            arac={{ csv: { ad: `kontrol-plani-${String(resim.id)}`, satirlar } }} />
        )}
      </div>
      {createPortal(
        <div className="km-st-kp-baski" aria-hidden="true">
          <h1>Kontrol planı · {baslik} · {asamaAdi(resim.kontrolAsamasi)}</h1>
          <table>
            <thead><tr>{['Karakteristik', 'Sınıf', 'Tolerans', 'Oluşturan op', 'Kontrol eden op', 'Ölçüm yöntemi', 'Numune', 'Tepki planı'].map((b) => <th key={b}>{b}</th>)}</tr></thead>
            <tbody>{satirlar.map((s) => (
              <tr key={s.no}>
                <td>{`${String(s.no)} · ${s.olcu}`}</td><td>{s.sinif ?? ''}</td><td>{s.tolerans}</td><td>{s.olusturan ?? ''}</td>
                <td>{satirMetni(s.kontrolEden)}</td><td>{s.olcum ?? OLCUM_YOK}</td><td>{satirMetni(s.numune)}</td><td>{s.tepki ?? ''}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>, document.body,
      )}
    </Pencere>
  );
}
