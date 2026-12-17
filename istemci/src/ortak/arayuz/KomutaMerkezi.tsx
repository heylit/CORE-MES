import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Aciliyet, GidisatOlcusu } from '#paylasilan/sozlesme/pano.ts';
import type { AnaSayfaKaynagi, IsSatiri } from '../rota/ana-sayfa.ts';
import { birimli, kiyasYonu } from './olcu-bicimi.ts';
import { useSayac } from './grafik/hareket.ts';
import { Simge } from './Simge.tsx';
import './komuta-merkezi.css';

// Rol panosunun düzeni (4594 a): koyu sahne, canlı saat ve günün ilerleyişi, sayarak gelen halka göstergeler, "Bugün dikkat"
// akışı, canlı atölye (makine haritası), son günlerin ısı şeridi; halkaya basınca ilgili grafik açılır.
// Bütün sayılar rolün kendi kaynaklarından gelir; veri yoksa halka boş kalır, sıfır uydurulmaz.

export interface OlcuSatiri { olcu: GidisatOlcusu; kaynak: AnaSayfaKaynagi }

export interface PanoVerisi {
  ad: string | undefined;
  gunOzeti: string | null;
  isler: readonly IsSatiri[];
  olcular: readonly OlcuSatiri[];
  grafikler: readonly AnaSayfaKaynagi[];
  alinamayanIs: readonly string[];
  alinamayanOlcu: readonly string[];
  yukleniyor: boolean;
  yonetimLinki: boolean;
}

const DIKKAT_SINIRI = 6;
const ACILIYET_ADI: Readonly<Record<Aciliyet, string>> = { gecikmis: 'Gecikmiş', bekliyor: 'Bekliyor', bugun: 'Bugün', hafta: 'Bu hafta' };

function selam(saat: number): string {
  if (saat < 5) return 'İyi geceler';
  if (saat < 12) return 'Günaydın';
  if (saat < 18) return 'İyi günler';
  return 'İyi akşamlar';
}

function useSimdi(): Date {
  const [simdi, simdiYaz] = useState(() => new Date());
  useEffect(() => {
    const zaman = setInterval(() => simdiYaz(new Date()), 15_000);
    return () => clearInterval(zaman);
  }, []);
  return simdi;
}

// Halkanın doluluğu: yüzde ölçüsünde değerin kendisi, planlı ölçüde plana oran, yoksa geçmiş serinin en büyüğüne oran.
function oran(o: GidisatOlcusu): number | null {
  if (o.deger === null) return null;
  if (o.birim === '%') return Math.max(0, Math.min(1, o.deger / 100));
  if (o.plan !== null && o.plan > 0) return Math.max(0, Math.min(1, o.deger / o.plan));
  // Planı ve yüzdesi olmayan ölçüde halka yalnız geçmişe göre dolar; geçmişi yoksa boş kalır (dolu halka "hedefe ulaştı" okunur).
  if (o.seri.length < 2) return null;
  const enBuyuk = Math.max(o.deger, ...o.seri);
  return enBuyuk > 0 ? o.deger / enBuyuk : 0;
}

// Sayı sayarken değişir; düğmenin adı son değeri, planı ve kıyası bir kez söyler.
function halkaAdi(o: GidisatOlcusu, kiyasEtiketi: string | null): string {
  if (o.deger === null) return `${o.ad}: veri yok`;
  const plan = o.plan !== null && o.plan > 0 ? `, plan ${birimli(o.plan, o.birim)}` : '';
  const kiyas = kiyasEtiketi !== null && o.kiyas !== null && o.kiyas.deger !== null ? `, ${kiyasEtiketi} ${birimli(o.kiyas.deger, o.birim)}` : '';
  return `${o.ad}: ${birimli(o.deger, o.birim)}${plan}${kiyas}`;
}

function Halka({ satir, secili, sec }: { satir: OlcuSatiri; secili: boolean; sec: () => void }) {
  const { olcu } = satir;
  const doluluk = oran(olcu);
  const gorunen = useSayac(olcu.deger) ?? olcu.deger;
  const yon = kiyasYonu(olcu);
  const cevre = 2 * Math.PI * 52;
  // Birim sayının altına iner: "4 makine" tek satırda halkanın iç çapına sığmaz.
  const ayriBirim = olcu.birim !== '' && olcu.birim !== '%';
  const etiket = olcu.kiyas === null ? null : /\d/.test(olcu.kiyas.etiket) ? 'geçen dönem' : olcu.kiyas.etiket;
  return (
    <li className="tc-km-halka" data-yon={yon}>
      <button type="button" aria-pressed={secili} onClick={sec} aria-label={halkaAdi(olcu, etiket)}>
        <svg className="tc-km-halka-cizim" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <circle className="tc-km-halka-iz" cx="60" cy="60" r="52" />
          {doluluk !== null && (
            <circle className="tc-km-halka-dolgu" cx="60" cy="60" r="52" strokeDasharray={cevre} strokeDashoffset={cevre * (1 - doluluk)} />
          )}
        </svg>
        <span className="tc-km-halka-ic">
          <span className="tc-km-halka-deger">{gorunen === null ? '—' : birimli(Number.isInteger(olcu.deger) ? Math.round(gorunen) : gorunen, ayriBirim ? '' : olcu.birim)}</span>
          {gorunen !== null && ayriBirim && <span className="tc-km-halka-birim">{olcu.birim}</span>}
          {olcu.plan !== null && olcu.plan > 0 && <span className="tc-km-halka-plan">/ {birimli(olcu.plan, ayriBirim ? '' : olcu.birim)}</span>}
        </span>
        <span className="tc-km-halka-ad">{olcu.ad}</span>
        {etiket !== null && olcu.kiyas !== null && (
          <span className="tc-km-halka-kiyas">
            {yon !== 'notr' && <Simge ad={(olcu.deger ?? 0) >= (olcu.kiyas.deger ?? 0) ? 'up' : 'down'} boyut="k" />}
            {etiket}{olcu.kiyas.deger === null ? '' : ` ${birimli(olcu.kiyas.deger, olcu.birim)}`}
          </span>
        )}
      </button>
    </li>
  );
}

function IsiSeridi({ olcu }: { olcu: GidisatOlcusu }) {
  const seri = olcu.seri.slice(-30);
  // Düzey en küçük ile en büyük arasında dağıtılır; yalnız en büyüğe oranlamak birbirine yakın günleri aynı renge boyar.
  const enBuyuk = Math.max(...seri, 1);
  const enKucuk = Math.min(...seri.filter((v) => v > 0), enBuyuk);
  const duzey = (v: number): number => (v === 0 ? 0 : enBuyuk === enKucuk ? 4 : 1 + Math.round(((v - enKucuk) / (enBuyuk - enKucuk)) * 3));
  return (
    <figure className="tc-km-isi">
      <figcaption><Simge ad="calendar" boyut="k" />{olcu.ad}, son {seri.length} kayıt</figcaption>
      <ol>
        {seri.map((v, i) => (
          <li key={i} data-duzey={duzey(v)} title={birimli(v, olcu.birim)} />
        ))}
      </ol>
    </figure>
  );
}

function Dikkat({ satir }: { satir: IsSatiri }) {
  const { kalem, kaynak } = satir;
  return (
    <li className="tc-km-dikkat" data-aciliyet={kalem.aciliyet}>
      <span className="tc-km-dikkat-nokta" aria-hidden="true" />
      <span className="tc-km-dikkat-simge"><Simge ad={kaynak.simge} /></span>
      <span className="tc-km-dikkat-govde">
        <span className="tc-km-dikkat-etiket">{ACILIYET_ADI[kalem.aciliyet]} · {kaynak.baslik}</span>
        <span className="tc-km-dikkat-baslik">{kalem.baslik}</span>
      </span>
      <Link className="tc-km-dikkat-eylem" to={kalem.yol}>{kalem.eylem}<Simge ad="chev-right" boyut="k" /></Link>
    </li>
  );
}

// Halkanın açtığı grafik: ölçüyle aynı adlı grafik, yoksa aynı modülün ilk grafiği.
function ilgiliGrafik(satir: OlcuSatiri | undefined, grafikler: readonly AnaSayfaKaynagi[]): AnaSayfaKaynagi | undefined {
  if (satir === undefined) return undefined;
  const ayniAd = satir.kaynak.anahtar.replace(/-olcu$/, '-grafik');
  return grafikler.find((g) => g.anahtar === ayniAd) ?? grafikler.find((g) => g.modul !== undefined && g.modul === satir.kaynak.modul);
}

export function KomutaMerkezi({ veri, tumGrafikler }: { veri: PanoVerisi; tumGrafikler: readonly AnaSayfaKaynagi[] }) {
  const simdi = useSimdi();
  const [tema, temaYaz] = useState<'koyu' | 'acik'>('koyu');
  const halkalar = veri.olcular.filter((o) => o.olcu.dagilim.length === 0).slice(0, 6);
  const [secili, seciliYaz] = useState<string | null>(null);
  const seciliSatir = halkalar.find((h) => h.olcu.anahtar === secili);
  const derin = ilgiliGrafik(seciliSatir, tumGrafikler);
  const atolye = tumGrafikler.find((g) => /makine-grafik$/.test(g.anahtar));
  // Ana sayfa en çok dört grafik çizer (1772 c): canlı atölye ve altında bir grafik sağ sütunda, iki grafik altta; işaretliler önce.
  const [yanGrafik, ...altGrafikler] = veri.grafikler.filter((g) => g !== atolye && g !== derin).slice(0, 3);
  const [tumIsler, tumIslerYaz] = useState(false);
  const gorunenIsler = tumIsler ? veri.isler : veri.isler.slice(0, DIKKAT_SINIRI);
  const isiOlcu = veri.olcular.find((o) => o.olcu.seri.length >= 7)?.olcu;
  const gunOrani = (simdi.getHours() * 60 + simdi.getMinutes()) / (24 * 60);
  const gecikmis = veri.isler.filter((s) => s.kalem.aciliyet === 'gecikmis').length;
  const saat = simdi.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  const tarih = simdi.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="tc-km" data-theme={tema === 'koyu' ? 'dark' : 'light'}>
      <header className="tc-km-ust">
        <div className="tc-km-selam">
          <p className="tc-km-tarih">{tarih}</p>
          <p className="tc-km-selam-metni">{selam(simdi.getHours())}{veri.ad === undefined ? '' : `, ${veri.ad}`}</p>
          {veri.gunOzeti !== null && <p className="tc-km-ozet">{veri.gunOzeti}</p>}
        </div>
        <div className="tc-km-saat">
          <span className="tc-km-saat-deger"><span className="tc-km-canli" aria-hidden="true" />{saat}</span>
          <span className="tc-km-gun" role="img" aria-label={`Günün yüzde ${Math.round(gunOrani * 100)} kadarı geçti`}>
            <svg viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <rect className="tc-km-gun-iz" width="100" height="4" />
              <rect className="tc-km-gun-dolgu" width={gunOrani * 100} height="4" />
            </svg>
          </span>
          <span className="tc-km-saat-alt">Günün %{Math.round(gunOrani * 100)} geçti</span>
          <div className="tc-km-araclar">
            {veri.yonetimLinki && <Link className="tc-km-arac" to="/pano"><Simge ad="chart" boyut="k" />Yönetim panosu</Link>}
            <button type="button" className="tc-km-arac" onClick={() => temaYaz((t) => (t === 'koyu' ? 'acik' : 'koyu'))}>
              <Simge ad={tema === 'koyu' ? 'sun' : 'moon'} boyut="k" />{tema === 'koyu' ? 'Aydınlık' : 'Karanlık'}
            </button>
          </div>
        </div>
      </header>

      {(halkalar.length > 0 || veri.alinamayanOlcu.length > 0) && (
        <section aria-label="Göstergeler">
          <ul className="tc-km-halkalar">
            {halkalar.map((h) => (
              <Halka key={h.olcu.anahtar} satir={h} secili={h.olcu.anahtar === secili}
                sec={() => seciliYaz((s) => (s === h.olcu.anahtar ? null : h.olcu.anahtar))} />
            ))}
          </ul>
          {veri.alinamayanOlcu.length > 0 && <p className="tc-km-hata" role="alert"><Simge ad="alert" boyut="k" />Alınamadı: {veri.alinamayanOlcu.join(', ')}</p>}
          {seciliSatir !== undefined && (
            <div className="tc-km-derin">
              <h2 className="tc-km-baslik"><Simge ad="zin" boyut="k" />{seciliSatir.olcu.ad}: ayrıntı</h2>
              {derin !== undefined ? <derin.kaynak /> : <p className="tc-km-bos">Bu ölçünün ayrıntı grafiği yok; Yönetim panosunda bakın.</p>}
            </div>
          )}
        </section>
      )}

      <div className="tc-km-izgara">
        <section className="tc-km-kutu tc-km-dikkatler" aria-label="Bugün dikkat">
          <h2 className="tc-km-baslik">
            <Simge ad="bolt" boyut="k" />Bugün dikkat
            {veri.isler.length > 0 && <span className="tc-km-sayac" data-kirmizi={gecikmis > 0 || undefined}>{veri.isler.length}</span>}
          </h2>
          {veri.yukleniyor && veri.isler.length === 0 && <p className="tc-km-bos">Yükleniyor…</p>}
          {!veri.yukleniyor && veri.isler.length === 0 && <p className="tc-km-bos" data-tamam><Simge ad="check" />Her şey yolunda; bekleyen iş yok.</p>}
          {veri.isler.length > 0 && <ol className="tc-km-dikkat-listesi">{gorunenIsler.map((s) => <Dikkat key={`${s.kaynak.anahtar}:${s.kalem.anahtar}`} satir={s} />)}</ol>}
          {veri.isler.length > DIKKAT_SINIRI && (
            <button type="button" className="tc-km-arac tc-km-tumu" aria-expanded={tumIsler} onClick={() => tumIslerYaz((t) => !t)}>
              <Simge ad={tumIsler ? 'minus' : 'plus'} boyut="k" />{tumIsler ? 'Daha az göster' : `${veri.isler.length - DIKKAT_SINIRI} iş daha`}
            </button>
          )}
          {veri.alinamayanIs.length > 0 && <p className="tc-km-hata"><Simge ad="alert" boyut="k" />Alınamadı: {veri.alinamayanIs.join(', ')}</p>}
          {isiOlcu !== undefined && <IsiSeridi olcu={isiOlcu} />}
        </section>
        {(atolye !== undefined || yanGrafik !== undefined) && (
          <div className="tc-km-sag">
            {atolye !== undefined && (
              <section className="tc-km-kutu tc-km-atolye" aria-label="Canlı atölye">
                <h2 className="tc-km-baslik"><span className="tc-km-canli" aria-hidden="true" />Canlı atölye</h2>
                <atolye.kaynak />
              </section>
            )}
            {yanGrafik !== undefined && <yanGrafik.kaynak />}
          </div>
        )}
      </div>

      {altGrafikler.length > 0 && (
        <div className="tc-km-grafikler">{altGrafikler.map((g) => <g.kaynak key={g.anahtar} />)}</div>
      )}
    </div>
  );
}
