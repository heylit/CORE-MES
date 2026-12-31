import { useMemo, type ReactNode } from 'react';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { CubukListesiKarti } from '../../../../ortak/arayuz/PanoGrafikleri.tsx';
import { GrafikKarti } from '../../../../ortak/arayuz/GrafikKarti.tsx';
import { adimDagilimi, yaslandirma } from '../dof/dof-kurallari.ts';
import { iki, sayiMetni, YOK } from '../bicim.ts';
import { bugun, icinde, tedarikciNcr, tedarikciNotu, type KmTon } from '../kurallar.ts';
import { CIDDIYET } from '../sabitler.ts';
import { tespitYerleri } from '../ncr/ncr-kurallari.ts';
import type { EkranOzellikleri } from '../sekmeler.ts';
import { hataliParcaToplami, useHataliParca } from '../tedarikciler/hatali-parca.ts';
import { aylar } from './aylar.ts';
import { Grafik, VeriYok, type RenkAdi } from './Grafik.tsx';
import { aylikIlkGecis, gostergeleriHesapla, kalibrasyonYuku, oranTonu, pareto, ppmTonu } from './hesap.ts';
import './k4.css';

function Kutucuk({ ton, deger, baslik, alt }: { ton: KmTon; deger: string; baslik: string; alt: string }) {
  return (
    <div className={`tc-km4-kpi${ton ? ` tc-km4-kpi-${ton}` : ''}`}>
      <span className="tc-km4-kpi-deger mono">{deger}</span>
      <span className="tc-km4-kpi-baslik">{baslik}</span>
      <span className="tc-km4-kpi-alt">{alt}</span>
    </div>
  );
}

function Panel({ baslik, alt, children, sinif = '' }: { baslik: string; alt?: string; children: ReactNode; sinif?: string }) {
  return (
    <section className={`tc-km4-panel ${sinif}`}>
      <h2 className="tc-km4-panel-baslik">{baslik}</h2>
      {alt && <p className="tc-km-soluk">{alt}</p>}
      {children}
    </section>
  );
}

const SIDDET_RENGI: Record<string, RenkAdi> = { Kritik: 'kirmizi', Majör: 'amber', Minör: 'celik' };

// Üstteki özetin dışında kalan sayı ve grafikler. Dönemi grafiğin altında yazar: her biri kendi sınırıyla okunur.
export function OtekiGrafikler({ veri, git }: Pick<EkranOzellikleri, 'veri' | 'git'>) {
  const g = useMemo(() => gostergeleriHesapla(veri), [veri]);
  const ay = useMemo(() => aylar(12), []);
  const yerler = useMemo(() => tespitYerleri(veri.ncr.filter((n) => icinde(n.tarih, 365))), [veri.ncr]);
  const p = useMemo(() => pareto(veri.ncr.filter((n) => icinde(n.tarih, 365))), [veri.ncr]);
  const aylikNcr = CIDDIYET.map((c) => ay.map((a) => veri.ncr.filter((n) => n.ciddiyet === c && (n.tarih ?? '').startsWith(a.anahtar)).length));
  const hatali = useHataliParca();
  const firmalar = hatali.data?.firmalar ?? [];
  const toplam = hataliParcaToplami(firmalar);
  const ppmSatirlari = firmalar
    .map((f) => ({ ad: veri.sup.find((s) => s.firmaId === f.firmaId)?.ad ?? `Firma ${String(f.firmaId)}`, ppm: f.milyonda }))
    .sort((a, b) => b.ppm - a.ppm);
  const ppmYok = hatali.isError ? 'Hatalı parça oranı okunamadı.' : hatali.isPending ? 'Yükleniyor' : 'Veri yok. Son 12 ayda giriş kontrolü biten, adetle gelen lot olunca oluşur.';
  const yuk = useMemo(() => kalibrasyonYuku(veri.dev), [veri.dev]);
  const ilkGecisAylik = aylikIlkGecis(veri, ay.map((a) => a.anahtar));

  const noktalar = veri.sup.filter((s) => s.kaliteSkor !== null && s.kaliteSkor !== undefined && s.teslimatSkor !== null && s.teslimatSkor !== undefined)
    .map((s) => ({ x: Number(s.teslimatSkor), y: Number(s.kaliteSkor), ad: s.ad ?? s.kod ?? s._id, ton: tedarikciNotu(s).ton }));
  const ncrSirasi = veri.sup.map((s) => ({ ...s, ncrSayisi: tedarikciNcr(s, veri.ncr) })).filter((s) => s.ncrSayisi > 0).sort((a, b) => b.ncrSayisi - a.ncrSayisi).slice(0, 10);

  return (
    <div className="tc-km4">
      <section className="tc-km4-kpiler" aria-label="Öteki sayılar">
        <Kutucuk ton={oranTonu(g.ilkGecis)} deger={g.ilkGecis === null ? YOK : `%${g.ilkGecis}`} baslik="İlk geçiş oranı" alt={`Son 30 gün, ${g.ilkGecisSayisi} muayene`} />
        <Kutucuk ton={oranTonu(g.lotKabul)} deger={g.lotKabul === null ? YOK : `%${g.lotKabul}`} baslik="Kontrol lotu kabul oranı" alt={`Son 90 gün, ${g.lotSayisi} lot`} />
        <Kutucuk ton={ppmTonu(toplam.milyonda)} deger={toplam.milyonda === null ? YOK : sayiMetni(toplam.milyonda)} baslik="Tedarikçi PPM"
          alt={toplam.milyonda === null ? (hatali.isError ? 'Okunamadı' : hatali.isPending ? 'Yükleniyor' : 'Veri yok, son 12 ay') : `${sayiMetni(toplam.hatali)} hatalı / ${sayiMetni(toplam.gelen)} gelen, son 12 ay`} />
        <Kutucuk ton={g.karantinaTonu} deger={String(g.karantinaSayisi)} baslik="Karantinada bekleyen lot" alt={`${sayiMetni(g.karantinaMiktari)} adet ürün`} />
        <Kutucuk ton={g.gecersizCihaz ? 'kotu' : g.yaklasanCihaz ? 'uyari' : 'iyi'} deger={String(g.gecersizCihaz)} baslik="Geçersiz cihaz" alt={`${g.yaklasanCihaz} cihaz 30 gün içinde`} />
      </section>
      <Panel baslik="Kalite kapıları" alt="Son 90 gün. Bir kapıda ret birikmesi, önceki kapının hatayı yakalayamadığını gösterir.">
        <div className="tc-km4-kapilar">
          {g.kapilar.map((k) => (
            <div key={k.tur} className="tc-km4-kapi">
              <h3>{k.tur === 'FAI' ? 'İlk parça (FAI)' : `${k.tur} muayene`}</h3>
              <span className="tc-km4-kapi-n mono">{k.n}</span>
              <span className={k.ret ? 'tc-km4-kapi-ret tc-km4-kotu' : 'tc-km4-kapi-ret'}>{k.ret} ret</span>
            </div>
          ))}
          <div className="tc-km4-kapi tc-km4-kapi-son">
            <h3>Sevke hazır</h3>
            <span className="tc-km4-kapi-n mono">{g.sevkeHazir}</span>
            <span className="tc-km4-kapi-ret">final kabul</span>
          </div>
        </div>
      </Panel>
      <div className="tc-km4-izgara3">
        <Panel baslik="İlk geçiş oranı" alt="Aylık, muayene ve lot kararı birlikte; hedef %95">
          {veri.insp.length || veri.lot.length
            ? <Grafik etiket="Aylık ilk geçiş oranı" anahtar={JSON.stringify(ilkGecisAylik)} kur={(r) => ({
                type: 'line',
                data: { labels: ay.map((a) => a.etiket), datasets: [
                  { label: 'İlk geçiş %', data: ilkGecisAylik, borderColor: r('zeytin'), backgroundColor: r('zeytin'), spanGaps: true, tension: 0.2, pointRadius: 3 },
                  { label: 'Hedef', data: ay.map(() => 95), borderColor: r('soluk'), borderDash: [5, 4], pointRadius: 0, borderWidth: 1 },
                ] },
                options: { scales: { y: { min: 50, max: 100, ticks: { callback: (v) => `${v}%` } }, x: { grid: { display: false } } }, plugins: { legend: { display: false } } },
              })} />
            : <VeriYok />}
        </Panel>
        <Panel baslik="Hata tipi Pareto" alt="Son 12 ay; çizgi kümülatif yüzde">
          {veri.ncr.length
            ? <Grafik etiket="Hata tipi Pareto" anahtar={JSON.stringify(p)} kur={(r) => ({
                type: 'bar',
                data: { labels: p.map((x) => x.etiket), datasets: [
                  { type: 'bar', label: 'Adet', data: p.map((x) => x.adet), backgroundColor: r('celik'), yAxisID: 'y' },
                  { type: 'line', label: 'Kümülatif %', data: p.map((x) => x.kumulatif), borderColor: r('kirmizi'), backgroundColor: r('kirmizi'), pointRadius: 3, tension: 0, yAxisID: 'y1' },
                ] },
                options: { scales: {
                  x: { grid: { display: false }, ticks: { maxRotation: 50, minRotation: 30, autoSkip: false, font: { size: 11 } } },
                  y: { beginAtZero: true, ticks: { precision: 0 } },
                  y1: { position: 'right', min: 0, max: 100, grid: { display: false }, ticks: { callback: (v) => `${v}%` } },
                }, plugins: { legend: { position: 'bottom' } } },
              })} />
            : <VeriYok>Uygunsuzluk kaydı eklendiğinde Pareto oluşur.</VeriYok>}
        </Panel>
        <Panel baslik="Tedarikçi PPM" alt="Son 12 ay; giriş kontrolünde hatalı adet / gelen adet">
          {ppmSatirlari.length
            ? <Grafik etiket="Tedarikçi PPM" anahtar={JSON.stringify(ppmSatirlari)} kur={(r) => ({
                type: 'bar',
                data: { labels: ppmSatirlari.map((x) => x.ad), datasets: [{ label: 'PPM', data: ppmSatirlari.map((x) => x.ppm), backgroundColor: ppmSatirlari.map((x) => (x.ppm > 2000 ? r('kirmizi') : x.ppm > 500 ? r('amber') : r('zeytin'))) }] },
                options: { indexAxis: 'y', scales: { x: { beginAtZero: true }, y: { grid: { display: false }, ticks: { font: { size: 11 } } } }, plugins: { legend: { display: false } } },
              })} />
            : <VeriYok>{ppmYok}</VeriYok>}
        </Panel>
      </div>
      <div className="tc-km4-izgara2">
        <Panel baslik="Aylık uygunsuzluk" alt="Son 12 ay, ciddiyete göre">
          <Grafik etiket="Aylık uygunsuzluk" anahtar={JSON.stringify(aylikNcr)} kur={(r) => ({
            type: 'bar',
            data: { labels: ay.map((a) => a.etiket), datasets: CIDDIYET.map((c, i) => ({ label: c, data: aylikNcr[i] ?? [], backgroundColor: r(SIDDET_RENGI[c] ?? 'celik') })) },
            options: { scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { position: 'bottom' } } },
          })} />
        </Panel>
        <Panel baslik="Nerede bulundu" alt="Son 12 ay. Müşteride ya da sahada bulunan hata, iç kapıların kaçırdığını gösterir.">
          {yerler.length
            ? <Grafik etiket="Uygunsuzluğun bulunduğu yer" anahtar={JSON.stringify(yerler)} kur={(r) => ({
              type: 'bar',
              data: { labels: yerler.map((y) => y.etiket), datasets: [{ data: yerler.map((y) => y.deger), backgroundColor: yerler.map((y) => r(y.ton ? 'kirmizi' : 'celik')) }] },
              options: { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } }, plugins: { legend: { display: false } } },
            })} />
            : <VeriYok>Uygunsuzluk kaydı eklendiğinde dağılım oluşur.</VeriYok>}
        </Panel>
        <Panel baslik="Süreç yeteneği uyarıları" alt="Cpk 1,33 altındaki ölçüler (en az 10 ölçüm)">
          {g.yetenekUyarilari.length
            ? (
              <ul className="tc-km4-liste">
                {g.yetenekUyarilari.slice(0, 6).map((s) => (
                  <li key={s.k}>
                    <span className={`tc-km4-isaret tc-km4-g-${s.durum.ton || 'notr'}`} aria-hidden="true" />
                    <span>{s.pn}: {s.ad} <span className="tc-km-soluk">(n {s.n})</span></span>
                    <Dugme tur="ikincil" onClick={() => git('parcalar', { parca: s.pn, sekme: 'analiz' })}>Cpk {iki(s.cpk)}</Dugme>
                  </li>
                ))}
              </ul>
            )
            : <p className="tc-km4-veri-yok"><b>Uyarı yok</b><br />{g.olculenVar ? 'Yeterli ölçümü olan ölçülerin yeteneği uygun.' : 'Emir ölçümlerinin yeteneği Parçalar sayfasında, parçanın Analiz sekmesindedir.'}</p>}
        </Panel>
        <Panel baslik="Önümüzdeki 6 ayın kalibrasyon yükü" alt="Süresi dolanlar ilk sütunda; laboratuvar planlaması ve bütçe için">
          {veri.dev.length
            ? <Grafik etiket="Kalibrasyon yükü" boy="kisa" anahtar={JSON.stringify(yuk)} kur={(r) => ({
                type: 'bar',
                data: { labels: yuk.etiketler, datasets: [{ label: 'Cihaz', data: yuk.degerler, backgroundColor: yuk.degerler.map((_, i) => (i === 0 ? r('kirmizi') : i === 1 ? r('amber') : r('celik'))) }] },
                options: { scales: { y: { beginAtZero: true, ticks: { precision: 0 } }, x: { grid: { display: false } } }, plugins: { legend: { display: false } } },
              })} />
            : <VeriYok>Cihaz eklendiğinde plan oluşur.</VeriYok>}
        </Panel>
      </div>
      <div className="tc-km4-izgara2">
        <Panel baslik="Kalite ve teslimat konumu" alt="Sağ üst bölge hedef; sol alt bölge geliştirme veya ikame planı gerektirir.">
          {veri.sup.length
            ? <Grafik etiket="Kalite ve teslimat konumu" boy="uzun" anahtar={JSON.stringify(noktalar)} kur={(r) => ({
                type: 'scatter',
                data: { datasets: [{ label: 'Tedarikçi', data: noktalar.map((p) => ({ x: p.x, y: p.y })), backgroundColor: noktalar.map((p) => r(p.ton === 'iyi' ? 'zeytin' : p.ton === 'uyari' ? 'amber' : 'kirmizi')), pointRadius: 7 }] },
                options: {
                  scales: { x: { min: 40, max: 100, title: { display: true, text: 'Zamanında teslimat' } }, y: { min: 40, max: 100, title: { display: true, text: 'Kalite skoru' } } },
                  plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => { const p = noktalar[c.dataIndex]; return p ? `${p.ad}: kalite ${p.y}, teslimat ${p.x}` : ''; } } } },
                },
              })} />
            : <VeriYok />}
        </Panel>
        <Panel baslik="Tedarikçi kaynaklı uygunsuzluk" alt="Son 12 ay">
          {veri.sup.length
            ? <Grafik etiket="Tedarikçi kaynaklı uygunsuzluk" boy="uzun" anahtar={JSON.stringify(ncrSirasi.map((s) => [s.ad, s.ncrSayisi]))} kur={(r) => ({
                type: 'bar',
                data: { labels: ncrSirasi.map((s) => s.ad ?? s._id), datasets: [{ label: 'Uygunsuzluk', data: ncrSirasi.map((s) => s.ncrSayisi), backgroundColor: ncrSirasi.map((s) => (s.ncrSayisi >= 3 ? r('kirmizi') : r('celik'))) }] },
                options: { indexAxis: 'y', scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } }, plugins: { legend: { display: false } } },
              })} />
            : <VeriYok />}
        </Panel>
      </div>
      <div className="tc-km4-izgara2">
        <CubukListesiKarti baslik="Açık DÖF yaşlandırma" simge="clock" altMetin="Açılıştan bu yana geçen gün" satirlar={veri.capa.length ? yaslandirma(veri.capa, bugun()) : null} birim="adet" />
        <GrafikKarti baslik="Açık DÖF adımları" simge="chart" tur="cubuk" altMetin="D4'te yığılma, kök neden analizinin tıkandığını gösterir." noktalar={veri.capa.length ? adimDagilimi(veri.capa) : null} birim="adet" />
      </div>
    </div>
  );
}
