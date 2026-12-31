import { Fragment } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { DagitilmamisCevabi, GorevlerimCevabi, Proje, ProjeListesiCevabi, ProjeListesiSorgusu, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Dugme, DurumKutusu, Secim, type Secenek } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { GOREV_ISLEMI } from './gosterim.ts';
import { EMIR_OKUMA_ISLEMLERI } from './ProjeEmirleri.tsx';
import { ProjeGorevleri } from './ProjeGorevleri.tsx';
import { ProjeGorevlerim } from './ProjeGorevlerim.tsx';
import './projeler.css';

const BENIM = 'benim';
const PROJE_OKUMA = ['sayfa.projeler', 'projeler.oku'] as const;
// Seçicide yalnız aktif projeler; sunucunun sayfa boyu üst sınırı kadar.
const AKTIF_PROJELER: ProjeListesiSorgusu = { durum: 'aktif', sirala: 'kod', sayfaBoyu: 200 };

// 3444 a: sistemdeki tek görev sayfası. "Benim görevlerim" kişinin açık proje ve hazırlık görevleridir; proje seçilince o projenin
// bütün görevleri (Liste, Emir × madde, Pano) gelir. Düzen 3: geniş ekranda solda kapsam listesi, dar ekranda aynı liste seçicidir.
// Projeyi okuyamayan kişi listeyi görmez, yalnız kendi görevini görür.
export function Gorevler() {
  const [adres, adresYaz] = useSearchParams();
  const yonlendir = useNavigate();
  const islemler = useOturum().data?.islemler ?? [];
  const projeOkur = PROJE_OKUMA.some((i) => islemler.includes(i));
  const emirleriGorur = EMIR_OKUMA_ISLEMLERI.some((i) => islemler.includes(i));
  const ham = adres.get('proje');
  const istenen = ham !== null && /^[1-9]\d{0,9}$/.test(ham) ? Number(ham) : null;
  const projeId = projeOkur ? istenen : null;

  const liste = useQuery({
    queryKey: anahtarlar.liste(AKTIF_PROJELER),
    queryFn: () => api.get<ProjeListesiCevabi>(`/projeler${sorguMetni(AKTIF_PROJELER)}`),
    enabled: projeOkur,
  });
  const proje = useQuery({ queryKey: anahtarlar.ayrinti(projeId ?? 0), queryFn: () => api.get<Proje>(`/projeler/${String(projeId)}`), enabled: projeId !== null });
  const yonetim = useQuery({
    queryKey: anahtarlar.yonetim(projeId ?? 0),
    queryFn: () => api.get<ProjeYonetimiCevabi>(`/projeler/${String(projeId)}/yonetim`),
    enabled: projeId !== null,
  });
  // Sol listedeki sayı; ProjeGorevlerim ile aynı sorgu, ikinci istek gitmez.
  const benim = useQuery({ queryKey: anahtarlar.gorevlerim, queryFn: () => api.get<GorevlerimCevabi>('/projeler/gorevlerim/liste'), enabled: projeOkur });
  const p = proje.data;
  // 3458-2 a: görevi dağıtılmamış aktif projeler görev yazana şeritte; tıklayınca o projenin Görevleri dağıt ekranı açılır.
  const dagitir = islemler.includes(GOREV_ISLEMI);
  const bekleyen = useQuery({
    queryKey: anahtarlar.dagitilmamis, queryFn: () => api.get<DagitilmamisCevabi>('/projeler/dagitim/bekleyenler'), enabled: dagitir && projeId === null,
  });
  const bekleyenler = projeId === null ? bekleyen.data?.projeler ?? [] : [];

  const projeSecenekleri: Secenek[] = (liste.data?.satirlar ?? []).map((s) => ({ deger: String(s.id), baslik: `${s.kod} · ${s.ad}` }));
  // Projeden açılan kapalı ya da listeye sığmayan proje de seçili görünsün.
  if (p !== undefined && !projeSecenekleri.some((s) => s.deger === String(p.id))) projeSecenekleri.unshift({ deger: String(p.id), baslik: `${p.kod} · ${p.ad}` });
  const secenekler: Secenek[] = [{ deger: BENIM, baslik: 'Benim görevlerim' }, ...projeSecenekleri];
  const sec = (deger: string) => { adresYaz(deger === BENIM ? {} : { proje: deger }); };

  const serit = bekleyenler.length === 0 ? null : (
    <div className="tc-prj-dagit-serit" role="note" aria-label="Görevi dağıtılmamış projeler">
      <span>Görevi dağıtılmamış {bekleyenler.length} proje var.</span>
      <div className="tc-prj-dagit-projeler">
        {bekleyenler.slice(0, 5).map((x) => (
          <Dugme key={x.id} simge="users" onClick={() => { void yonlendir(`/projeler/${String(x.id)}/gorev-dagit`); }}>{x.kod}</Dugme>
        ))}
        {bekleyenler.length > 5 && <span className="tc-prj-soluk">+{bekleyenler.length - 5}</span>}
      </div>
    </div>
  );
  const icerik = projeId === null
    ? <>{serit}<ProjeGorevlerim /></>
    // Arkadaki yenileme düşerse eldeki liste ve açık form kalır.
    : (proje.isError && p === undefined) || (yonetim.isError && yonetim.data === undefined)
      ? (
        <DurumKutusu
          durum="hata" mesaj={hataIletisi(proje.error ?? yonetim.error, 'Projenin görevleri alınamadı')}
          yenile={() => { void proje.refetch(); void yonetim.refetch(); }}
        />
      )
      : p === undefined || yonetim.data === undefined
        ? <DurumKutusu durum="yukleniyor" />
        : <ProjeGorevleri projeId={p.id} yonetim={yonetim.data} acik={p.durum === 'aktif'} emirleriGorur={emirleriGorur} />;

  return (
    <div className="tc-prj-icerik">
      {/* Sayfa adı kabuğun başlığındadır; burada yalnız projeden gelene geri dönüş. */}
      {p !== undefined && (
        <div className="tc-prj-bas">
          <Dugme simge="chev-left" onClick={() => { void yonlendir(`/projeler/${String(p.id)}`); }}>{p.kod}</Dugme>
        </div>
      )}
      {projeOkur
        ? (
          <div className="tc-prj-gorev-duzen">
            <nav className="tc-prj-kapsam" aria-label="Gösterilen görevler">
              {secenekler.map((s, i) => {
                const secili = s.deger === (projeId === null ? BENIM : String(projeId));
                return (
                  <Fragment key={s.deger}>
                    {i === 1 && <span className="tc-prj-kapsam-baslik">Projeler</span>}
                    <button type="button" className="tc-prj-kapsam-madde" aria-current={secili ? 'true' : undefined} onClick={() => { sec(s.deger); }}>
                      <span>{s.baslik}</span>
                      {s.deger === BENIM && benim.data !== undefined && <span className="tc-prj-soluk">{benim.data.gorevler.length}</span>}
                    </button>
                  </Fragment>
                );
              })}
            </nav>
            <div className="tc-prj-icerik">
              <div className="tc-prj-gosterilen">
                <Secim etiket="Gösterilen" secenekler={secenekler} value={projeId === null ? BENIM : String(projeId)} onChange={(e) => { sec(e.target.value); }} />
              </div>
              {icerik}
            </div>
          </div>
        )
        : icerik}
    </div>
  );
}
