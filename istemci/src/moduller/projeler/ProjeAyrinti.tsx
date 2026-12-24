import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type { Proje, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Dugme, DurumKutusu, KademeRozeti, Kart, KlasorBaglantisi, Rozet, Sekmeler, type Sekme, LogoBagi, LogoRozeti, useLogoRozetleri } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { ProjePlani } from '../plan/disari.ts';
import { HEDEF_YUZDESI_ISLEMI, ProjeMaliyeti } from '../proje-maliyet/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ApqpAc, ProjeApqp, useApqp } from './ApqpSekmesi.tsx';
import { APQP_YAZ } from './apqp-gorunum.ts';
import { DURUM_METNI, DURUM_TONU, MALIYET_ISLEMI, STATU_ISLEMI, butceMetni, tarihMetni } from './gosterim.ts';
import { KilometreTaslari } from './KilometreTaslari.tsx';
import { useIslemVar } from './komut.ts';
import { ProjeOzeti } from './ProjeOzeti.tsx';
import { StatuGecmisi } from './StatuGecmisi.tsx';
import { StatuCipi, StatuPenceresi } from './StatuPenceresi.tsx';
import { EMIR_OKUMA_ISLEMLERI, ProjeEmirleri } from './ProjeEmirleri.tsx';
import { ProjeFormu } from './ProjeFormu.tsx';
import { ProjeArsivdenCikar } from './ProjeArsivdenCikar.tsx';
import { ProjeIptal } from './ProjeIptal.tsx';
import { ProjeLogoSatiri } from './ProjeLogoSatiri.tsx';
import { BitisBagi, ProjeKalemleri } from './ProjeKalemleri.tsx';
import './projeler.css';

type SekmeAdi = 'ozet' | 'apqp' | 'kalemler' | 'taslar' | 'plan' | 'emirler' | 'maliyet' | 'gecmis' | 'genel';

const YONETIM_SEKMELERI: ReadonlySet<SekmeAdi> = new Set(['ozet', 'taslar', 'gecmis']);

export function ProjeAyrinti() {
  const { id: ham } = useParams();
  const id = Number(ham);
  const gecerli = Number.isSafeInteger(id) && id > 0;
  const yonlendir = useNavigate();
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('projeler.yaz') === true;
  const maliyetGorur = oturum.data?.islemler.includes(MALIYET_ISLEMI) === true;
  // Maliyeti gören hedefi ve harcananı Maliyet sekmesinde tutarıyla görür; yüzde yalnız görmeyene yazılır.
  const yuzdeGorur = !maliyetGorur && oturum.data?.islemler.includes(HEDEF_YUZDESI_ISLEMI) === true;
  const emirleriGorur = EMIR_OKUMA_ISLEMLERI.some((i) => oturum.data?.islemler.includes(i) === true);
  const statuYazabilir = useIslemVar(STATU_ISLEMI);
  const [secili, sec] = useState<SekmeAdi>('ozet');
  const [duzenle, duzenleYaz] = useState(false);
  const [statuAcik, statuAcikYaz] = useState(false);
  const [apqpAcik, apqpAcikYaz] = useState(false);
  const apqpYazar = useIslemVar(APQP_YAZ);
  // 3845 a: APQP isteğe bağlıdır; sekme yalnız APQP açılmış projede, Özet'in hemen yanında.
  const apqp = useApqp(id, gecerli);
  const apqpVar = apqp.data?.apqp != null;
  const sorgu = useQuery({ queryKey: anahtarlar.ayrinti(id), queryFn: () => api.get<Proje>(`/projeler/${id}`), enabled: gecerli });
  const yonetim = useQuery({
    queryKey: anahtarlar.yonetim(id),
    queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${id}/yonetim`),
    enabled: gecerli,
  });
  const p = sorgu.data;
  const y = yonetim.data;
  const siparisli = p !== undefined && p.siparisId !== null;
  const sekmeler: Sekme<SekmeAdi>[] = [
    { anahtar: 'ozet', baslik: 'Özet', simge: 'chart' },
    ...(apqpVar ? [{ anahtar: 'apqp', baslik: 'APQP', simge: 'clipboard-check' } as const] : []),
    // 3244, 4020 c: projenin siparişleri ve kalemleri; siparişsiz projede sekme yalnız sipariş ekleyebilene (aktif proje, yazan).
    ...(siparisli || (yazabilir && p?.durum === 'aktif') ? [{ anahtar: 'kalemler', baslik: 'Siparişler', simge: 'box' } as const] : []),
    { anahtar: 'taslar', baslik: 'Kilometre taşları', simge: 'flag' },
    { anahtar: 'plan', baslik: 'Plan', simge: 'clock' },
    ...(emirleriGorur ? [{ anahtar: 'emirler', baslik: 'Üretim emirleri', simge: 'list' } as const] : []),
    ...(maliyetGorur ? [{ anahtar: 'maliyet', baslik: 'Maliyet', simge: 'lira' } as const] : []),
    { anahtar: 'gecmis', baslik: 'Statü geçmişi', simge: 'clock' },
    { anahtar: 'genel', baslik: 'Genel', simge: 'book' },
  ];
  const sekme = sekmeler.some((s) => s.anahtar === secili) ? secili : 'ozet';
  // 3344: başlıkta Logo'ya gidiş rozeti; ayrıntısı Genel'deki Logo satırında.
  const logo = useLogoRozetleri('proje', gecerli ? [id] : []);

  if (!gecerli) return <DurumKutusu durum="hata" mesaj="Proje bulunamadı" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Proje alınamadı')} yenile={() => { void sorgu.refetch(); }} />;
  if (!p) return <DurumKutusu durum="yukleniyor" />;

  return (
    <div className="tc-prj-icerik">
      <header className="tc-prj-bas">
        <Dugme simge="back" onClick={() => { void yonlendir('/projeler'); }}>Projeler</Dugme>
        <h1 className="tc-prj-baslik">{p.kod} · {p.ad}</h1>
        <Rozet ton={DURUM_TONU[p.durum]}>{DURUM_METNI[p.durum]}</Rozet>
        {p.arsiv && <Rozet ton="uyari">Arşivde</Rozet>}
        {p.kademe != null && <KademeRozeti kademe={p.kademe} />}
        <LogoRozeti bilgi={logo.durum(p.id)} hata={logo.hata} baslik /><LogoBagi tur="proje" id={p.id} bilgi={logo.durum(p.id)} />
        <StatuCipi statu={y?.statu ?? p.statu} {...(statuYazabilir && y ? { tikla: () => { statuAcikYaz(true); } } : {})} />
        <div className="tc-prj-bas-sag">
          <KlasorBaglantisi tur="proje" id={p.id} />
          {/* 3444 a: görevler sekmede değil, tek Görevler sayfasında; düğme sayfayı bu proje seçili açar. */}
          <Dugme simge="check" onClick={() => { void yonlendir(`/proje-gorevlerim?proje=${String(p.id)}`); }}>
            {y ? `Görevler (${String(y.gorevler.length)})` : 'Görevler'}
          </Dugme>
          {apqpYazar && apqp.data?.apqp === null && p.durum === 'aktif' && <Dugme simge="clipboard-check" onClick={() => { apqpAcikYaz(true); }}>APQP aç</Dugme>}
          {yazabilir && p.arsiv && <ProjeArsivdenCikar proje={p} />}
          {yazabilir && <Dugme simge="edit" onClick={() => { duzenleYaz(true); }}>Düzenle</Dugme>}
          {yazabilir && p.durum === 'aktif' && <ProjeIptal proje={p} />}
        </div>
      </header>
      <Sekmeler etiket="Proje bölümleri" sekmeler={sekmeler} secili={sekme} sec={sec} />
      {YONETIM_SEKMELERI.has(sekme) && (yonetim.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(yonetim.error, 'Proje yönetimi alınamadı')} yenile={() => { void yonetim.refetch(); }} />
        : !y && <DurumKutusu durum="yukleniyor" />)}
      {y && sekme === 'ozet' && <ProjeOzeti projeId={p.id} yonetim={y} emirleriGorur={emirleriGorur} yuzdeGorur={yuzdeGorur} />}
      {y && sekme === 'taslar' && <KilometreTaslari projeId={p.id} yonetim={y} acik={p.durum === 'aktif'} />}
      {y && sekme === 'gecmis' && <StatuGecmisi gecmis={y.statuGecmisi} />}
      {sekme === 'apqp' && <ProjeApqp projeId={p.id} acik={p.durum === 'aktif'} />}
      {sekme === 'genel' && <Kart baslik="Proje bilgisi">
        <dl className="tc-prj-bilgi">
          <dt>Proje no</dt><dd>{p.kod}</dd>
          <dt>Müşteri</dt><dd>{p.firmaAd ?? '—'}</dd>
          {p.firmaKodu !== null && <><dt>Firma kodu</dt><dd>{p.firmaKodu}</dd></>}
          <dt>Başlangıç</dt><dd>{tarihMetni(p.baslangic)}</dd>
          <dt>Bitiş</dt><dd className="tc-prj-bag">{tarihMetni(p.bitis)} <BitisBagi proje={p} yazabilir={yazabilir} /></dd>
          <dt>Logo</dt><dd><ProjeLogoSatiri projeId={p.id} /></dd>
          {maliyetGorur && <><dt>Bütçe</dt><dd>{butceMetni(p.butceTutari, p.butceParaBirimi)}</dd></>}
          <dt>Açıklama</dt><dd>{p.aciklama ?? '—'}</dd>
        </dl>
      </Kart>}
      {sekme === 'kalemler' && <ProjeKalemleri proje={p} emirleriGorur={emirleriGorur} yazabilir={yazabilir} />}
      {sekme === 'plan' && <ProjePlani projeId={p.id} />}
      {sekme === 'emirler' && <ProjeEmirleri projeId={p.id} />}
      {sekme === 'maliyet' && <ProjeMaliyeti projeId={p.id} />}
      {apqpAcik && <ApqpAc projeId={p.id} kapat={() => { apqpAcikYaz(false); sec('apqp'); }} />}
      {duzenle && <ProjeFormu proje={p} kapat={() => { duzenleYaz(false); }} />}
      {statuAcik && y && <StatuPenceresi projeId={p.id} yonetim={y} kapat={() => { statuAcikYaz(false); }} />}
    </div>
  );
}
