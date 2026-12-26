import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { Alarm, AlarmListeCevabi, AyarDenetimiCevabi, KorumaCevabi, OzetCevabi } from '#paylasilan/sozlesme/guvenlik.ts';
import { DurumKutusu, EksikKaynaklar, gelmeyenKaynaklar, Simge, type EkranKaynagi } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { CizgiGrafik, girisYorumu, type SaglikTonu } from '../sistem/disari.ts';
import { AlarmAyrintisi } from './Alarmlar.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { GENEL_TONU, genelDurum, guvenlikAltMetni, guvenlikBasligi } from './genel-durum.ts';
import { KORUMA_ADI, saatMetni } from './gorunum.ts';
import { KararKarti } from './KararKarti.tsx';
import { alarmKarari, kararSirasi, korumaKararlari, korumaListesi, olayAkisi, type Karar } from './karar.ts';
import './guvenlik.css';

// Panoya bakan elle yenilemek zorunda kalmasın; tarama dakikada bir koşar.
export const YENILEME_MS = 30_000;

const ISIK_SIMGESI: Record<SaglikTonu, SimgeAdi> = { tamam: 'check', uyari: 'alert', hata: 'alert', pasif: 'clock' };

function Isik({ ust, ton, baslik, alt }: { ust: string; ton: SaglikTonu; baslik: string; alt: string }) {
  return (
    <section className="tc-guvenlik-isik-kart" data-ton={ton} aria-label={`${ust} özeti`}>
      <span className="tc-guvenlik-isik" aria-hidden="true"><Simge ad={ISIK_SIMGESI[ton]} /></span>
      <div>
        <span className="tc-guvenlik-isik-ust">{ust}</span>
        <h2>{baslik}</h2>
        <p>{alt}</p>
      </div>
    </section>
  );
}

function Bolum({ baslik, ek, children }: { baslik: string; ek?: string; children: ReactNode }) {
  const kimlik = `tc-guvenlik-bolum-${baslik.toLocaleLowerCase('tr').replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className="tc-guvenlik-bolum" aria-labelledby={kimlik}>
      <h2 id={kimlik}>{baslik}{ek !== undefined && <span className="tc-guvenlik-not"> {ek}</span>}</h2>
      {children}
    </section>
  );
}

function Korumalar({ koruma, ayar }: { koruma: KorumaCevabi | null; ayar: AyarDenetimiCevabi | null }) {
  const satirlar = korumaListesi(koruma, ayar);
  if (satirlar.length === 0) return <DurumKutusu durum="yukleniyor" />;
  const acik = satirlar.filter((s) => s.durum === 'acik').length;
  const kapali = satirlar.filter((s) => s.durum === 'kapali').length;
  return (
    <>
      <p className="tc-guvenlik-sayac"><b>{acik}</b> / {satirlar.length} koruma açık · <b>{kapali}</b> kapalı</p>
      <ul className="tc-guvenlik-korumalar">
        {satirlar.map((s) => (
          <li key={s.anahtar} data-durum={s.durum}>
            <span className="tc-guvenlik-koruma-simge" aria-hidden="true">
              <Simge ad={s.durum === 'acik' ? 'check' : s.durum === 'kapali' ? 'x' : s.durum === 'uyari' ? 'alert' : 'help'} boyut="k" />
            </span>
            <div>
              <b>{s.ad}</b>
              <span>{s.ne}</span>
              {s.durum !== 'acik' && <span className="tc-guvenlik-not">{s.ayrinti}</span>}
            </div>
            <em>{s.durum === 'uyari' ? 'Bakılmalı' : KORUMA_ADI[s.durum]}</em>
          </li>
        ))}
      </ul>
    </>
  );
}

function GirislerGrafigi({ o }: { o: OzetCevabi }) {
  const nokta = (oku: (s: OzetCevabi['saatlik'][number]) => number) => o.saatlik.map((s) => ({ an: new Date(s.saat), deger: oku(s) }));
  return (
    <CizgiGrafik
      baslik="Girişler" aciklama="son 24 saat, saatlik" birim="" etiket={(an) => saatMetni(an.toISOString())}
      yorum={girisYorumu(o.girisler.basarili, o.girisler.hatali)}
      seriler={[{ ad: 'Başarılı', ton: 'birinci', noktalar: nokta((s) => s.basarili) }, { ad: 'Hatalı', ton: 'ikinci', noktalar: nokta((s) => s.hatali) }]}
    />
  );
}

// Güvenliğin üç kaynağı; Durum sayfası da aynı kararları bunlardan okur.
export function useGuvenlikKaynaklari() {
  const gorur = useYetki().var('guvenlik.oku');
  const ozet = useQuery({ queryKey: anahtarlar.ozet, queryFn: () => api.get<OzetCevabi>('/guvenlik/ozet'), enabled: gorur, refetchInterval: YENILEME_MS });
  const alarmlar = useQuery({
    queryKey: anahtarlar.alarmlar('etkin', 1),
    queryFn: () => api.get<AlarmListeCevabi>('/guvenlik-alarmlari?gorunum=etkin&sayfa=1'),
    enabled: gorur, refetchInterval: YENILEME_MS,
  });
  const koruma = useQuery({ queryKey: anahtarlar.koruma, queryFn: () => api.get<KorumaCevabi>('/guvenlik/koruma'), enabled: gorur, refetchInterval: YENILEME_MS });
  const kararlar: Karar[] = kararSirasi([
    ...(alarmlar.data?.satirlar ?? []).map(alarmKarari),
    ...(koruma.data ? korumaKararlari(koruma.data) : []),
  ]);
  return { gorur, ozet, alarmlar, koruma, kararlar };
}

// Güvenlik > Genel: önce ışık, sonra karar bekleyenler (en önemlisi üstte), korumalar, girişler ve son 24 saat. Ayrıntı ve işlemler yandaki bölümlerdedir.
export function GuvenlikGenel() {
  const yonetir = useYetki().var('guvenlik.yonet');
  const [secili, seciliYaz] = useState<Alarm | null>(null);
  const { ozet, alarmlar, koruma, kararlar } = useGuvenlikKaynaklari();
  const ayar = useQuery({
    queryKey: anahtarlar.ayarDenetimi, queryFn: () => api.get<AyarDenetimiCevabi>('/guvenlik/ayar-denetimi'), refetchInterval: YENILEME_MS,
  });

  if (ozet.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (ozet.isError) return <DurumKutusu durum="hata" yenile={() => { void ozet.refetch(); }} />;
  const o = ozet.data;
  const durum = genelDurum(o);
  const kararKaynaklari: EkranKaynagi[] = [{ anahtar: 'alarm', ad: 'Alarmlar', sorgu: alarmlar }, { anahtar: 'koruma', ad: 'Korumalar', sorgu: koruma }];
  const kararEksik = gelmeyenKaynaklar(kararKaynaklari).size > 0;
  const kararBekler = kararKaynaklari.some((k) => k.sorgu.data === undefined && !k.sorgu.isError);
  const gorunmeyen = (alarmlar.data?.toplam ?? 0) - (alarmlar.data?.satirlar.length ?? 0);

  return (
    <div className="tc-guvenlik tc-guvenlik-merkez">
      <div className="tc-guvenlik-isiklar" aria-live="polite">
        <Isik ust="Güvenlik" ton={GENEL_TONU[durum]} baslik={guvenlikBasligi(o, durum)} alt={guvenlikAltMetni(o)} />
      </div>

      <Bolum baslik="Karar bekleyenler" ek={kararlar.length === 0 ? undefined : kararEksik ? 'önce en önemlisi' : `${kararlar.length} konu · önce en önemlisi`}>
        <EksikKaynaklar kaynaklar={kararKaynaklari} etkisi="Bu listede karar bekleyen konu eksik olabilir." />
        {alarmlar.isPending || (kararlar.length === 0 && kararBekler) ? <DurumKutusu durum="yukleniyor" />
          : kararlar.length === 0 ? !kararEksik && <p className="tc-guvenlik-bos"><Simge ad="check" boyut="k" /> Karar bekleyen konu yok.</p>
            : <div className="tc-guvenlik-kararlar">{kararlar.map((k, i) => <KararKarti key={k.anahtar} karar={k} yonetir={yonetir} incele={seciliYaz} oncelikli={i === 0} />)}</div>}
        {gorunmeyen > 0 && <p className="tc-guvenlik-not">{gorunmeyen} alarm daha var. <Link className="tc-guvenlik-bag" to="/sistem/guvenlik/alarmlar">Bütün alarmlar</Link></p>}
      </Bolum>

      <Bolum baslik="Korumalar" ek="açık olanlar sizi neyden korur">
        {koruma.isError ? <DurumKutusu durum="hata" yenile={() => { void koruma.refetch(); }} /> : (
          <>
            <EksikKaynaklar kaynaklar={[{ anahtar: 'ayar', ad: 'Ayar denetimi', sorgu: ayar }]} etkisi="Geri yükleme denemesi listede yok." />
            <Korumalar koruma={koruma.data ?? null} ayar={ayar.data ?? null} />
          </>
        )}
      </Bolum>

      <GirislerGrafigi o={o} />

      <Bolum baslik="Son 24 saatte olanlar">
        <ul className="tc-guvenlik-akis">
          {olayAkisi(o, new Date()).map((a) => (
            <li key={a.anahtar} data-ton={a.ton}>
              {a.zaman === null ? <span className="mono">gün boyu</span> : <time className="mono" dateTime={a.zaman}>{saatMetni(a.zaman)}</time>}
              <i aria-hidden="true" />
              <div><b>{a.baslik}</b><span className="tc-guvenlik-not">{a.alt}</span></div>
            </li>
          ))}
        </ul>
      </Bolum>

      {secili !== null && <AlarmAyrintisi alarm={secili} degisti={seciliYaz} kapat={() => seciliYaz(null)} />}
    </div>
  );
}
