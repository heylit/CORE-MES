import { useEffect, useRef, useState } from 'react';
import { Bant, Dugme, Kart, Secim, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import type { Komut } from '../akislar.ts';
import { ymLabel, ymLong } from '../motor.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { useFinansKomutu } from '../veri.ts';
import { KilitBandi, KilitGecmisi, KilitPenceresi, useDonemKilitleri } from './AyKilidi.tsx';
import { eksikMaddeler, eskiAylar, ilkKapanisAyi, KAPANIS_MADDELERI, KAPANIS_UCU, kapanisAylari, kapanisIlerlemesi, kayitliAylar } from './hesap.ts';
import { Cubuk, Not, Serit } from './parcalar.tsx';
import { RaporAraclari } from './RaporAraclari.tsx';
import './raporlar.css';

// Ay sonu kapanışı (prototip VIEWS.aysonu): on maddelik kontrol listesi, ay seçimi; işaret sunucuya tek komutla gider.
export function AyKapanisi({ finans, yetki, kayitGir }: EkranOzellikleri) {
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  const kilitler = useDonemKilitleri();
  const [pencere, pencereYaz] = useState<'kilitle' | 'ac' | null>(null);
  const [ay, setAy] = useState(() => (finans ? ilkKapanisAyi(finans.motor.bugun) : ''));
  const kilitliAylar = kilitler.data?.kilitliDonemler ?? [];
  const kilitli = kilitliAylar.includes(ay);
  // Kilitleyen kişi sayfanın altındadır; sonuç gelince odak üste gider, pencere kapanırken odağı düğmeye geri verdiği için kapanıştan sonra.
  const beklenen = useRef<'kilitle' | 'ac' | null>(null), bant = useRef<HTMLDivElement>(null), kart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pencere !== null || beklenen.current === null || kilitli !== (beklenen.current === 'kilitle')) return;
    beklenen.current = null;
    (kilitli ? bant : kart).current?.focus();
  }, [kilitli, pencere]);
  if (!finans) return null;
  const isaretli = finans.motor.durum.closing[ay] ?? {};
  const n = kapanisIlerlemesi(isaretli), toplam = KAPANIS_MADDELERI.length;
  const bugun = kilitler.data?.bugun ?? finans.motor.bugun, serit = kapanisAylari(bugun);
  const gecmis = kilitler.data?.gecmis.filter((g) => g.donem === ay) ?? [];
  const eskiler = eskiAylar(bugun, [...kilitliAylar, ...(kilitler.data?.gecmis ?? []).map((g) => g.donem), ...kayitliAylar(finans.ham)]);
  const bitti = ay < bugun.slice(0, 7);
  const isaretle = (madde: string, deger: boolean) => {
    const k: Komut = { uc: `POST ${KAPANIS_UCU}`, govde: { donem: ay, madde, isaretli: deger }, tekrar: false, basari: '' };
    komut.mutate({ komutlar: [k] }, { onError: (h) => bildir('hata', hataIletisi(h, 'Kapanış işaretlenemedi.')) });
  };
  return (
    <div className="tc-fr">
      <RaporAraclari>
        <Serit<string> etiket="Kapanış ayı" secenekler={serit.map((x) => ({ deger: x, baslik: ymLabel(x) }))} secili={ay} sec={setAy} />
        {eskiler.length > 0 && (
          <Secim
            etiket="Eski aylar" value={serit.includes(ay) ? '' : ay} bosSecenek="Seçin"
            secenekler={eskiler.map((x) => ({ deger: x, baslik: `${ymLong(x)}${kilitliAylar.includes(x) ? ', kilitli' : ''}` }))} onChange={(e) => { if (e.target.value !== '') setAy(e.target.value); }}
          />
        )}
      </RaporAraclari>
      <Not>Her ay sonunda yapılması gereken kontroller.{!kilitli && ' İşaretledikçe ilerleme kaydedilir.'}</Not>
      {kilitler.isError && <Bant ton="hata">Kilit durumu alınamadı: {hataIletisi(kilitler.error, 'sayfayı yenileyin.')}</Bant>}
      <div ref={kart} tabIndex={-1} className="tc-fr-kilit-odak">
      <Kart baslik={`${ymLong(ay)} kapanışı`} sag={<small className="tc-fr-soluk">{n} / {toplam} tamamlandı</small>}>
        {kilitli && <div ref={bant} tabIndex={-1} className="tc-fr-kilit-bant tc-fr-kilit-odak"><KilitBandi ay={ay} son={gecmis[0]} acabilir={yetki.donemAc} ac={() => { pencereYaz('ac'); }} /></div>}
        <Cubuk oran={n / toplam} durum={n === toplam ? 'calisiyor' : undefined} etiket={`${n} / ${toplam} tamamlandı`} />
        <ul className="tc-fr-kontrol">
          {KAPANIS_MADDELERI.map(([k, ad, aciklama]) => (
            <li key={k}>
              <label className="tc-fr-isaret">
                <input
                  type="checkbox"
                  checked={!!isaretli[k]}
                  disabled={!yetki.yaz || kilitli || komut.isPending}
                  onChange={(e) => isaretle(k, e.currentTarget.checked)}
                />
                <span><b>{ad}</b><small>{aciklama}</small></span>
              </label>
            </li>
          ))}
        </ul>
        {yetki.yaz && !kilitli && (
          <div className="tc-fr-dugmeler">
            {bitti && kilitler.data && <Dugme tur="birincil" simge="lock" onClick={() => { pencereYaz('kilitle'); }}>Ayı kilitle</Dugme>}
            <Dugme tur="ikincil" simge="building" onClick={() => kayitGir('banka')}>Banka bakiyesini eşitle</Dugme>
            <Dugme tur="ikincil" simge="clipboard-check" onClick={() => kayitGir('cekdurum')}>Çek durumlarını güncelle</Dugme>
          </div>
        )}
        {yetki.yaz && !bitti && <p className="tc-fr-not tc-fr-kilit-alt">Ay bitince buradan kilitlenir.</p>}
        {gecmis.length > (kilitli ? 1 : 0) && <div className="tc-fr-kilit-alt"><KilitGecmisi satirlar={gecmis} /></div>}
      </Kart>
      </div>
      {pencere && (
        <KilitPenceresi
          key={`${pencere}:${ay}`} islem={pencere} ay={ay} finans={finans} eksikler={eksikMaddeler(isaretli)}
          sonrakiKilitli={kilitliAylar.filter((x) => x > ay).sort()[0] ?? null} kapat={() => { pencereYaz(null); }} tamam={() => { beklenen.current = pencere; }}
        />
      )}
    </div>
  );
}
