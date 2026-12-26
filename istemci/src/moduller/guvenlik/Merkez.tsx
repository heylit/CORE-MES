import { useNavigate } from 'react-router-dom';
import { Bant, BilgiListesi, Dugme, DurumKutusu, GitBaglantisi, Kart, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { ILK_LISTE, OzetOlaylari, ekranFarkiMetni, gunluSaat, surumAdi, usePerformans, useRobotSonucu, useSistemSagligi, useSorunlar, useStokDenetimi, useSurumler } from '../sistem/disari.ts';
import { YENILEME_MS, useGuvenlikKaynaklari } from './Durum.tsx';
import { hukum, kaynak, konular, merkezKutulari, type Kaynaklar, type Konu, type MerkezKutusu } from './merkez.ts';
import './guvenlik.css';
import './merkez.css';

// Liste uzarsa en önemlileri yeter; gerisi kendi bölümündedir.
const KONU_EN_COK = 10;

function useKaynaklar(): Kaynaklar {
  const yetki = useYetki();
  const saglik = useSistemSagligi(YENILEME_MS);
  const sorunlar = useSorunlar(ILK_LISTE, YENILEME_MS);
  const g = useGuvenlikKaynaklari();
  const [stok, surumler, robot] = [useStokDenetimi(YENILEME_MS), useSurumler(YENILEME_MS), useRobotSonucu()];
  const [ekranHizi, ucHizi] = [usePerformans('ekran'), usePerformans('uc')];
  const [o, a, k] = [g.ozet.data, g.alarmlar.data, g.koruma.data];
  return {
    saglikli: saglik.saglikli,
    ayrinti: kaynak(saglik.ayrintiGorur, { isError: saglik.ayrinti?.isError ?? false, data: saglik.ayrinti?.data }),
    sonDakika: saglik.sonDakika,
    sorunlar: kaynak(yetki.var('saglik.ayrinti-oku'), sorunlar),
    hiz: kaynak(yetki.var('saglik.ayrinti-oku'), {
      isError: ekranHizi.isError || ucHizi.isError, data: ekranHizi.data === undefined || ucHizi.data === undefined ? undefined : { ekran: ekranHizi.data, uc: ucHizi.data },
    }),
    stok: kaynak(yetki.var('saglik.ayrinti-oku') && yetki.var('stok.eksi-onayla'), {
      isError: stok.isError,
      // Kurulum anı okunamazsa denetim yalnız yaşına göre değerlendirilir.
      data: stok.data === undefined || (surumler.data === undefined && !surumler.isError) ? undefined
        : { denetim: stok.data, kurulumAn: surumler.data?.satirlar.find((s) => s.commit === surumler.data.calisan)?.ilkAcilis ?? null },
    }),
    robot: kaynak(yetki.var('saglik.ayrinti-oku'), robot),
    guvenlik: kaynak(g.gorur, {
      isError: g.ozet.isError || g.alarmlar.isError || g.koruma.isError,
      data: o === undefined || a === undefined || k === undefined ? undefined : { ozet: o, kararlar: g.kararlar, alarmToplam: a.toplam ?? a.satirlar.length, alarmGorunen: a.satirlar.length },
    }),
  };
}

function Kutular({ kutular }: { kutular: readonly MerkezKutusu[] }) {
  const git = useNavigate();
  return (
    <ul className="tc-merkez-kutular" aria-label="Bölümlerin durumu">
      {kutular.map((k) => (
        <li key={k.anahtar} data-ton={k.ton}>
          <button type="button" disabled={k.yol === null} onClick={() => { if (k.yol !== null) void git(k.yol); }}>
            <span className="tc-merkez-kutu-ad"><Simge ad={k.simge} boyut="k" />{k.ad}</span>
            <b>{k.hukum}</b>
            <small>{k.alt}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

function KonuSatiri({ konu, ilk }: { konu: Konu; ilk: boolean }) {
  const git = useNavigate();
  const eylem = konu.eylem;
  return (
    <li data-ton={konu.ton}>
      <div className="tc-merkez-konu">
        <p className="tc-merkez-konu-ust"><Rozet ton={konu.ton}>{konu.onem}</Rozet><span className="tc-merkez-kutu-ad"><Simge ad={konu.simge} boyut="k" />{konu.alan}</span></p>
        <h3>{konu.baslik}</h3>
        <p>{konu.ne}</p>
        <p><b>Yapın:</b> {konu.yap}</p>
      </div>
      {eylem !== null && <Dugme tur={ilk ? 'birincil' : 'ikincil'} aria-label={`${eylem.metin}: ${konu.baslik}`} onClick={() => { void git(eylem.yol); }}>{eylem.metin}</Dugme>}
    </li>
  );
}

function Bakilacaklar({ liste, toplam, bekliyor }: { liste: readonly Konu[]; toplam: number; bekliyor: boolean }) {
  const gorunen = liste.slice(0, KONU_EN_COK);
  const kalan = toplam - gorunen.length;
  return (
    <Kart baslik="Bakılacaklar" simge="flag" baslikEki={toplam > 0 && <span className="tc-guvenlik-not">{toplam} konu, önce en önemlisi</span>}>
      {gorunen.length === 0
        ? bekliyor ? <DurumKutusu durum="yukleniyor" /> : <p className="tc-guvenlik-bos"><Simge ad="check" boyut="k" /> Okunan bölümlerde bakılacak konu yok.</p>
        : <ul className="tc-merkez-konular">{gorunen.map((k, i) => <KonuSatiri key={k.anahtar} konu={k} ilk={i === 0} />)}</ul>}
      {kalan > 0 && <p className="tc-guvenlik-not">{kalan} konu daha var; Sorunlar, Testler, Performans, Güvenlik ve Bakım bölümlerinde görünür.</p>}
    </Kart>
  );
}

function SonKurulum({ simdi, hiz }: { simdi: number; hiz: Kaynaklar['hiz'] }) {
  const git = useNavigate();
  const q = useSurumler(YENILEME_MS);
  const calisan = q.data?.satirlar.find((s) => s.commit === q.data.calisan);
  const ekranHizi = (fark: 'yavas' | 'hizli'): string => (hiz.hal === 'var' ? ekranFarkiMetni(hiz.veri.ekran, fark) : hiz.hal === 'bekliyor' ? 'Bakılıyor' : 'Okunamadı');
  return (
    <Kart baslik="Son kurulumdan beri" simge="download">
      {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />
        : q.data === undefined ? <DurumKutusu durum="yukleniyor" />
          : calisan === undefined ? <p className="tc-guvenlik-not">Çalışan sürüm bilinmiyor; karşılaştırma yapılamıyor.</p>
            : (
              <BilgiListesi satirlar={[
                ['Sürüm', <span key="surum" className="mono">{surumAdi(calisan)}</span>],
                ['İlk açılış', gunluSaat(calisan.ilkAcilis, simdi)],
                ['Yeni sorun', calisan.yeniSorun],
                ['Bu sürümde geri gelen', q.data.geriGelen],
                ['Düzelen, izlenen', q.data.duzelen],
                ['Yavaşlayan ekran', ekranHizi('yavas')],
                ['Hızlanan ekran', ekranHizi('hizli')],
              ]}
              />
            )}
      <div className="tc-merkez-kurulum-alt">
        <Dugme tur="ikincil" simge="chart" onClick={() => { void git('/sistem/performans'); }}>Hızı karşılaştır</Dugme>
        <GitBaglantisi to="/sistem/bakim/kurulumlar">Bütün kurulumlar</GitBaglantisi>
      </div>
    </Kart>
  );
}

// Sistem Merkezi'nin ilk sayfası (5110): tek cümle hüküm, bölümlerin durumu, yapılacaklar ve son kurulumun etkisi.
export function MerkezDurum({ simdi = Date.now() }: { simdi?: number }) {
  const k = useKaynaklar();
  const kutular = merkezKutulari(k, simdi);
  const { liste, toplam } = konular(k, simdi);
  const h = hukum(k, kutular, liste, toplam);
  const saglikGorur = k.ayrinti.hal !== 'yetkisiz';
  return (
    <div className="tc-guvenlik tc-merkez">
      <Bant ton={h.ton} rol="status" baslik={h.baslik}>{h.metin}</Bant>
      <Kutular kutular={kutular} />
      <div className="tc-merkez-sutunlar" data-tek={!saglikGorur || undefined}>
        <Bakilacaklar liste={liste} toplam={toplam} bekliyor={[k.ayrinti, k.sorunlar, k.guvenlik].some((x) => x.hal === 'bekliyor')} />
        {saglikGorur && <SonKurulum simdi={simdi} hiz={k.hiz} />}
      </div>
      {saglikGorur && <Kart><OzetOlaylari simdi={simdi} /></Kart>}
    </div>
  );
}
