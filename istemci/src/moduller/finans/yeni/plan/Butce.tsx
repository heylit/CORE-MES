import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { ChartConfiguration } from 'chart.js';
import type { ButceRaporuKapsami } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { Dugme, DurumKutusu, Kart, Rozet, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import type { Komut } from '../akislar.ts';
import { sayiMetni, tarih, tl } from '../bicim.ts';
import { fmtK, pct, ymLabel, ymLong, type FinansMotoru } from '../motor.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { useFinansKomutu } from '../veri.ts';
import { Grafik, saydam, temelAyar, type Renkler } from './grafik.tsx';
import { Gerceklesme } from './Gerceklesme.tsx';
import { OzetSeridi, SecimSeridi } from './parcalar.tsx';
import { YilButcesi } from './YilButcesi.tsx';
import {
  altiAyKomutlari, BUTCE_DURUM_ADI, butceAylari, butceKalemi, butceKomutu, butceTablosu, ilkButceAyi, type ButceDurumu, type ButceSatiri,
} from './plan.ts';

const DURUM_TONU: Record<ButceDurumu, RozetTonu> = { yok: 'pasif', asildi: 'hata', sinirda: 'uyari', hizli: 'uyari', plan: 'tamam' };
const kisaKalem = (k: string): string => k.replace(' (net maaş)', '').replace('Mal / hammadde alımı', 'Mal alımı');

// Bütçe (prototip VIEWS.butce). Tutar "bu aydan itibaren" geçerlidir; girişi finans.ayar yapar (uç), öteki rol yalnız okur.
function AylikButce({ finans, yetki }: EkranOzellikleri) {
  const [ay, ayYaz] = useState<string>(() => ilkButceAyi(finans?.motor.bugun ?? tesisGunu(Date.now())));
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  if (!finans) return null;
  const { motor } = finans;
  const T = butceTablosu(motor, ay);
  const A = motor.runAnalysis();
  // Girilen tutar bu aydan başlar: bu ay ya da gösterilen ay onaylı yıl bütçesinden okunuyorsa buradan değişmez.
  const buAyKaynagi = motor.ayButcesi(motor.monthly(1)[0]!).kaynak;
  const girilir = yetki.ayar && T.kaynak === null && buAyKaynagi === null;
  const onayliVar = Object.keys(motor.durum.yilButceleri ?? {}).length > 0;
  const kaynakAdi = T.kaynak ? `${T.kaynak.yil} bütçesi, onay ${tarih(T.kaynak.onayGunu)}` : onayliVar ? 'Eski aylık bütçe' : null;
  const gonder = (komutlar: Komut[]) => {
    if (!komutlar.length) return;
    komut.mutate({ komutlar }, {
      onSuccess: () => bildir('tamam', komutlar[0]!.basari),
      onError: (h) => bildir('hata', hataIletisi(h, 'Bütçe kaydedilemedi.')),
    });
  };
  const tutarGirdisi = (etiket: string, deger: number | null, kalem: ReturnType<typeof butceKalemi>, adim: number) => {
    if (!girilir || !kalem) return deger === null ? '—' : tl(deger);
    return <ButceGirdisi key={deger} etiket={etiket} deger={deger ?? 0} adim={adim} kaydet={(v) => gonder([butceKomutu(kalem, motor.bugun, v)])} />;
  };

  // Satış hedefi tablonun son satırıdır (prototipteki gibi): durum ve yıl ortalaması boş kalır.
  type Satir = ButceSatiri | { hedef: true };
  const hedefMi = (s: Satir): s is { hedef: true } => 'hedef' in s;
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'kalem', baslik: 'Kalem', hucre: (s) => (hedefMi(s) ? <b>Aylık satış hedefi</b> : s.kalem) },
    {
      anahtar: 'butce', baslik: 'Aylık bütçe', hizala: 'sag', mono: true,
      hucre: (s) => (hedefMi(s) ? tutarGirdisi('Satış hedefi', T.hedef || null, 'satis_hedefi', 10000) : tutarGirdisi(`${s.kalem} bütçesi`, s.butce, butceKalemi(s.kalem), 1000)),
    },
    { anahtar: 'gercek', baslik: 'Gerçekleşen', hizala: 'sag', mono: true, hucre: (s) => tl(hedefMi(s) ? T.satis : s.gercek) },
    {
      anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', mono: true,
      hucre: (s) => (hedefMi(s) ? tl(T.hedef - T.satis) : <span className={s.kalan < 0 ? 'tc-fc-eksi' : ''}>{tl(s.kalan)}</span>),
    },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => (hedefMi(s) ? ' ' : <Rozet ton={DURUM_TONU[s.durum]}>{BUTCE_DURUM_ADI[s.durum]}</Rozet>) },
    { anahtar: 'yil', baslik: 'Yıl ort.', hizala: 'sag', mono: true, hucre: (s) => (hedefMi(s) ? ' ' : <span className="tc-fy-not">{tl(s.yilOrt)}</span>) },
  ];
  const satirlar: Satir[] = [...T.satirlar, { hedef: true }];

  return (
    <>
      <p className="tc-fy-not">Her gider kalemi için aylık bütçe; gerçekleşenle fark anında görünür.{girilir ? ' Bütçe tutarını tabloda doğrudan değiştirebilirsiniz.' : T.kaynak ? ' Tutarlar onaylı yıl bütçesindendir, burada değişmez.' : yetki.ayar && buAyKaynagi ? ` İçinde bulunduğumuz ay ${buAyKaynagi.yil} bütçesinden okunuyor; bu ayın eski tutarı değişmez.` : ''}</p>
      <OzetSeridi etiket="Bütçe özeti" hucreler={[
        { etiket: T.kaynak ? 'Aylık bütçe (gider ve yatırım)' : 'Aylık gider bütçesi', deger: tl(T.toplamButce) },
        { etiket: T.kaynak ? 'Gerçekleşen (gider ve yatırım)' : 'Gerçekleşen gider', deger: tl(T.toplamGercek), alt: T.buAy ? `Ayın %${sayiMetni(T.ayOrani * 100)}'i geçti` : `${ymLong(T.ay)}, ay tamamlandı`, ton: T.toplamGercek > T.toplamButce ? 'eksi' : null },
        { etiket: 'Satış hedefi', deger: tl(T.hedef), alt: A.hf ? `Model tahmini: ${tl(A.hf.fc[0]!.v)}` : '' },
        { etiket: 'Satış (KDV hariç)', deger: tl(T.satis), alt: T.hedef ? `Hedefin ${pct(T.satis / T.hedef, 0)}'i` : 'Hedef girilmedi', ton: T.hedef && T.satis >= T.hedef * T.ayOrani ? 'arti' : 'uyari' },
      ]} />
      <Kart
        baslik={`Bütçe ve gerçekleşen: ${ymLong(ay)}`}
        baslikEki={kaynakAdi && <span className="tc-fy-not">{kaynakAdi}</span>}
        sag={(
          <div className="tc-fc-arac">
            {girilir && <Dugme simge="rotate" yukleniyor={komut.isPending} onClick={() => gonder(altiAyKomutlari(motor))}>Son 6 ay ortalamasıyla doldur</Dugme>}
            <SecimSeridi etiket="Ay" secenekler={butceAylari(motor.bugun).map((m) => [m, ymLabel(m)] as const)} secili={ay} sec={ayYaz} />
          </div>
        )}
      >
        <Tablo<Satir> etiket={`Bütçe ve gerçekleşen: ${ymLong(ay)}`} sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => (hedefMi(s) ? 'hedef' : s.kalem)} />
        <p className="tc-fy-not">"Hızlı gidiyor": harcama oranı ayın geçen kısmından belirgin yüksek. Maaş ve kira gibi ay başında ödenen kalemlerde bu normaldir.</p>
      </Kart>
      <Kart baslik="Görsel karşılaştırma" baslikEki={<span className="tc-fy-not">{ymLong(ay)}</span>}>
        <ButceGrafigi motor={motor} ay={ay} />
      </Kart>
    </>
  );
}

// Yıl bütçesini yalnız giren (muhasebe ve finans) ve onaylayan (Genel Müdür) görür. Birim müdürü yalnız kendi biriminin gerçekleşmesini
// açar; kapsamı sunucu verir, birimi olmayanda ekran bugünkü gibidir.
export function Butce(ozellikler: EkranOzellikleri) {
  const { finans, yetki } = ozellikler;
  const [arama, aramaYaz] = useSearchParams();
  const yilGorur = yetki.butceYaz || yetki.butceOnayla;
  const istenen = arama.get('gorunum');
  const kapsam = useQuery({ queryKey: ['finans', 'butce-raporu', 'kapsam'], enabled: !yilGorur && yetki.oku, queryFn: () => api.get<ButceRaporuKapsami>('/finans/butce-raporu/kapsam') });
  const birimler = kapsam.data?.birimler ?? [], raporGorur = yilGorur || birimler.length > 0;
  const gorunum = (istenen === 'yil' && yilGorur) || (istenen === 'gerceklesme' && raporGorur) ? istenen : 'aylik';
  const bugun = finans?.motor.bugun ?? tesisGunu(Date.now());
  const serit = (pasif: boolean) => (
    <SecimSeridi etiket="Bütçe görünümü" secenekler={[['aylik', 'Aylık bütçe'], ...(yilGorur ? [['yil', 'Yıl bütçesi'] as const] : []), ['gerceklesme', 'Gerçekleşme']] as const} secili={gorunum} sec={(g) => aramaYaz(g === 'aylik' ? {} : { gorunum: g }, { replace: true })} pasif={pasif} />
  );
  return (
    <div className="tc-fy-bolum tc-fc">
      {gorunum === 'yil' && <YilButcesi yetki={yetki} bugun={bugun} gorunumSeridi={serit} />}
      {gorunum === 'gerceklesme' && <Gerceklesme bugun={bugun} birimleri={yilGorur ? null : birimler} gorunumSeridi={serit(false)} />}
      {gorunum === 'aylik' && (istenen === 'gerceklesme' && kapsam.isPending && kapsam.fetchStatus !== 'idle' ? <DurumKutusu durum="yukleniyor" /> : <>{raporGorur && serit(false)}<AylikButce {...ozellikler} /></>)}
    </div>
  );
}

// Prototipte change olayıyla gönderilir (odak çıkınca ya da Enter); değişmeyen değer gönderilmez.
function ButceGirdisi({ etiket, deger, adim, kaydet }: { etiket: string; deger: number; adim: number; kaydet: (v: number) => void }) {
  const [metin, metinYaz] = useState(deger ? String(deger) : '');
  const bitir = () => { const v = Math.max(0, Number(metin) || 0); if (v !== deger) kaydet(v); };
  return (
    <input
      className="tc-alan-kutu tc-fc-butce-girdi" type="number" min={0} step={adim} inputMode="decimal" aria-label={etiket} value={metin}
      onChange={(e) => metinYaz(e.target.value)} onBlur={bitir} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); bitir(); } }}
    />
  );
}

function ButceGrafigi({ motor, ay }: { motor: FinansMotoru; ay: string }) {
  const kur = useCallback((r: Renkler): ChartConfiguration => {
    const T = butceTablosu(motor, ay);
    const satirlar = T.satirlar.filter((s) => s.butce || s.gercek);
    return {
      type: 'bar',
      data: {
        labels: satirlar.map((s) => kisaKalem(s.kalem)),
        datasets: [
          { label: 'Bütçe', data: satirlar.map((s) => s.butce), backgroundColor: saydam(r.bakiye, 0.25), borderColor: r.bakiye, borderWidth: 1, borderRadius: 4 },
          { label: 'Gerçekleşen', data: satirlar.map((s) => s.gercek), backgroundColor: satirlar.map((s) => (s.gercek > (s.butce ?? Infinity) ? r.cikis : r.giris)), borderRadius: 4 },
        ],
      },
      options: temelAyar(r, {
        indexAxis: 'y',
        scales: { x: { grid: { color: r.izgara }, ticks: { color: r.soluk, callback: (v) => fmtK(Number(v)) } }, y: { grid: { display: false }, ticks: { color: r.soluk } } },
        plugins: {
          legend: { labels: { color: r.soluk } },
          tooltip: { backgroundColor: r.metin, titleColor: r.zemin, bodyColor: r.zemin, callbacks: { label: (c) => ` ${c.dataset.label ?? ''}: ${tl(Number((c.parsed as { x: number }).x))}` } },
        },
      }),
    };
  }, [motor, ay]);
  return <Grafik etiket={`Bütçe ve gerçekleşen karşılaştırması: ${ymLong(ay)}`} boy="uzun" kur={kur} />;
}
