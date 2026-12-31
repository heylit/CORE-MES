import { useEffect, useState } from 'react';
import type { Gorev, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { useNavigate } from 'react-router-dom';
import { AcKapa, Dugme, Kart, Menu, Rozet, Tablo, kayitIziSutunu, type MenuOgesi, type Sutun } from '../../ortak/arayuz/index.ts';
import {
  GOREV_DURUMLARI, GOREV_DURUM_METNI, GOREV_DURUM_TONU, GOREV_ISLEMI, atamaMetni, bugun, gorevDurumMetni, gunFarki, sapmaMetni, tarihMetni,
} from './gosterim.ts';
import { GorevFormu } from './GorevFormu.tsx';
import { useIslemVar } from './komut.ts';
import { ProjeHazirlik } from './ProjeHazirlik.tsx';
import { useTopluIptal } from './GorevIptalPenceresi.tsx';

// Bitiş sapması: biten görevde gerçek bitiş, açık görevde bugün plan bitişini geçtiyse bugün; iptal edilen görevde yoktur.
// CSV'de tür ayrı sütun değil, adın önekidir: ekrandaki rozetle aynı ayrım.
export const gorevCsvAdi = (g: Gorev): string => g.hazirlikMaddesi === null ? g.ad : `Emir görevi: ${g.ad}`;

export function gorevSapmasi(g: Gorev, bugunTarihi: string): number | null {
  if (g.durum === 'iptal') return null;
  if (g.gercekBitis !== null) return gunFarki(g.planBitis, g.gercekBitis);
  return bugunTarihi > g.planBitis ? gunFarki(g.planBitis, bugunTarihi) : null;
}
// 3444 a: tablo kayan sütunlara sığsın diye bu yılın tarihi yılsız yazılır; CSV tam tarihi taşır.
const kisaTarih = (t: string | null, yil: string): string => (t !== null && t.startsWith(yil) ? tarihMetni(t).slice(0, 5) : tarihMetni(t));
export const gorevGecikiyor = (g: Gorev, bugunTarihi: string): boolean =>
  g.durum !== 'bitti' && g.durum !== 'iptal' && bugunTarihi > g.planBitis;

export function Ilerleme({ deger }: { deger: number | null }) {
  if (deger === null) return <span className="tc-prj-soluk">—</span>;
  return (
    <span className="tc-prj-ilerleme">
      <progress max={100} value={deger} aria-hidden="true" />
      <span>%{deger}</span>
    </span>
  );
}

type Gorunum = 'tablo' | 'matris' | 'pano';

// 3444 a: geniş ekranda Görevler sayfasının sol listesi tabloyu daraltır; orada tablo kart kipine dönmez, kendi kabında kayar.
// Dar ekranda (tablet, telefon) satır kartları kalır. Eşik projeler.css'teki sol liste eşiğiyle aynıdır.
const GENIS = '(min-width: 1024px)';
function useGenisEkran(): boolean {
  const sor = () => (typeof window.matchMedia === 'function' ? window.matchMedia(GENIS) : null);
  const [genis, genisYaz] = useState(() => sor()?.matches ?? false);
  useEffect(() => {
    const medya = sor();
    if (!medya) return undefined;
    const degisti = () => { genisYaz(medya.matches); };
    medya.addEventListener('change', degisti);
    return () => { medya.removeEventListener('change', degisti); };
  }, []);
  return genis;
}

// Tek görev şablonu: şablon satırı ya proje başına bir kez ya da her üretim emri için (maddeye bağlı) açılır; ikincisi listede
// "Emir görevi" rozetiyle ayrılır. "Emir × madde" görünümü onları emir ve madde tablosunda, maddenin sistemdeki hâliyle gösterir.
export function ProjeGorevleri({ projeId, yonetim, acik, emirleriGorur }: {
  projeId: number; yonetim: ProjeYonetimiCevabi; acik: boolean; emirleriGorur: boolean;
}) {
  const yazabilir = useIslemVar(GOREV_ISLEMI) && acik;
  const [secilenGorunum, gorunumYaz] = useState<Gorunum>('tablo');
  const gorunum = secilenGorunum === 'matris' && !emirleriGorur ? 'tablo' : secilenGorunum;
  const [form, formYaz] = useState<Gorev | 'yeni' | null>(null);
  // 3580: iptal edilen görev silinmez; liste kalabalık olmasın diye varsayılan gizlidir, anahtarın yanında sayısı yazar.
  const [iptalGoster, iptalGosterYaz] = useState(false);
  const iptalSayisi = yonetim.gorevler.filter((g) => g.durum === 'iptal').length;
  const gorunenler = iptalGoster ? yonetim.gorevler : yonetim.gorevler.filter((g) => g.durum !== 'iptal');
  const { toplu, pencere: iptalPenceresi } = useTopluIptal(
    yonetim.gorevler,
    (g) => ({ id: g.id, ad: g.ad, durum: g.durum, surum: g.surum, projeKod: null, hazirlik: g.hazirlikMaddesi !== null }),
    yazabilir,
  );
  const yonlendir = useNavigate();
  // Görevsiz projede şerit dağıt düğmesini taşır; araç çubuğunda ikincisi çıkmaz.
  const seritVar = yazabilir && yonetim.gorevler.length === 0 && !yonetim.gizliGorevVar;
  const dagitaGit = () => { void yonlendir(`/projeler/${String(projeId)}/gorev-dagit`); };
  // 3444: dar ekranda yalnız "Görev ekle" açıkta; öteki işlem bu menüde.
  const digerleri: MenuOgesi[] = [
    ...(yazabilir && !seritVar ? [{ anahtar: 'dagit', baslik: 'Görevleri dağıt', simge: 'users', sec: dagitaGit } satisfies MenuOgesi] : []),
  ];
  const gun = bugun();
  const genis = useGenisEkran();
  const yil = gun.slice(0, 4);
  const taslar = new Map(yonetim.kilometreTaslari.map((t) => [t.id, t.ad]));
  // 3458 (1 b): satır görevin kendi sayfasını açar (içerik, akış düğmeleri, düzenleme ve geçmiş orada).
  const sec = (g: Gorev) => { void yonlendir(`/proje-gorevlerim/${String(g.id)}`); };

  const sutunlar: Sutun<Gorev>[] = [
    { anahtar: 'ad', baslik: 'Görev', hucre: (g) => (
      <span>
        {g.hazirlikMaddesi !== null && <><Rozet ton="bilgi">Emir görevi</Rozet>{' '}</>}
        {g.ad}
        {g.kilometreTasiId !== null && <span className="tc-prj-soluk"> · {taslar.get(g.kilometreTasiId) ?? '—'}</span>}
        {g.asama !== null && <span className="tc-prj-soluk"> · {g.asama}</span>}
      </span>
    ), csv: gorevCsvAdi },
    { anahtar: 'yapan', baslik: 'Yapan', hucre: (g) => <YapanMetni g={g} />, csv: (g) => atamaMetni(g.sorumluAd, g.yapanRolAd) },
    { anahtar: 'kontrol', baslik: 'Kontrol eden', hucre: (g) => atamaMetni(g.kontrolKisiAd, g.kontrolRolAd, 'Yok') },
    { anahtar: 'plan', baslik: 'Plan', mono: true, hucre: (g) => `${kisaTarih(g.planBaslangic, yil)} – ${kisaTarih(g.planBitis, yil)}`, csv: (g) => `${tarihMetni(g.planBaslangic)} – ${tarihMetni(g.planBitis)}` },
    { anahtar: 'gercek', baslik: 'Gerçekleşen', mono: true, hucre: (g) => (
      g.gercekBaslangic === null ? '—' : `${kisaTarih(g.gercekBaslangic, yil)} – ${kisaTarih(g.gercekBitis, yil)}`
    ), csv: (g) => (g.gercekBaslangic === null ? '—' : `${tarihMetni(g.gercekBaslangic)} – ${tarihMetni(g.gercekBitis)}`) },
    { anahtar: 'sapma', baslik: 'Sapma', mono: true, kirilmaz: true, hizala: 'sag', hucre: (g) => {
      const s = gorevSapmasi(g, gun);
      return <span className={s !== null && s > 0 ? 'tc-prj-gec' : undefined}>{sapmaMetni(s)}</span>;
    } },
    { anahtar: 'ilerleme', baslik: 'İlerleme', hucre: (g) => <GorevIlerlemesi g={g} />, csv: (g) => String(g.ilerleme) },
    { anahtar: 'durum', baslik: 'Durum', sabit: 'sag', hucre: (g) => <Rozet ton={GOREV_DURUM_TONU[g.durum]}>{gorevDurumMetni(g)}</Rozet>, csv: gorevDurumMetni },
    kayitIziSutunu((g) => g.iz),
  ];

  return (
    <Kart baslik="Görevler" simge="list">
      {seritVar && (
        <div className="tc-prj-dagit-serit" role="note">
          <span>Bu projeye henüz görev dağıtılmadı. Şablonu seç, yapan ve kontrol edeni ata, bu işe özel görev ekle.</span>
          <Dugme tur="birincil" simge="users" onClick={dagitaGit}>Görevleri dağıt</Dugme>
        </div>
      )}
      <div className="tc-prj-gorunum">
        <div className="tc-prj-secici" role="group" aria-label="Görünüm">
          <Dugme simge="list" aria-pressed={gorunum === 'tablo'} onClick={() => { gorunumYaz('tablo'); }}>Liste</Dugme>
          {emirleriGorur && <Dugme simge="grid" aria-pressed={gorunum === 'matris'} onClick={() => { gorunumYaz('matris'); }}>Emir × madde</Dugme>}
          <Dugme simge="gantt" aria-pressed={gorunum === 'pano'} onClick={() => { gorunumYaz('pano'); }}>Pano</Dugme>
        </div>
        <div className="tc-prj-eylemler">
          {gorunum === 'tablo' && iptalSayisi > 0 && (
            <label className="tc-prj-iptal-anahtar">
              <AcKapa etiket={`İptalleri göster (${String(iptalSayisi)})`} acik={iptalGoster} degistir={iptalGosterYaz} />
              <span>İptalleri göster ({iptalSayisi})</span>
            </label>
          )}
          {yazabilir && !seritVar && <span className="tc-prj-genis"><Dugme simge="users" onClick={dagitaGit}>Görevleri dağıt</Dugme></span>}
          {digerleri.length > 0 && <span className="tc-prj-dar"><Menu etiket="Diğer görev işlemleri" metin="Diğer" ogeler={digerleri} /></span>}
          {yazabilir && <Dugme simge="plus" onClick={() => { formYaz('yeni'); }}>Görev ekle</Dugme>}
        </div>
      </div>
      {gorunum === 'matris' && <ProjeHazirlik projeId={projeId} />}
      {gorunum === 'matris' ? null : gorunum === 'tablo'
        ? (
          <Tablo
            etiket="Projenin görevleri"
            {...(genis ? { kip: 'kaydir' as const } : {})}
            sutunlar={sutunlar}
            satirlar={gorunenler}
            satirAnahtari={(g) => g.id}
            satirSec={sec}
            {...(toplu === undefined ? {} : { toplu })}
            bosMesaj={yonetim.gorevler.length > 0 ? 'Tüm görevler iptal edilmiş; “İptalleri göster” ile görün.' : bosMetni(yonetim.gizliGorevVar)}
          />
        )
        : <GorevPanosu gorevler={yonetim.gorevler} gun={gun} sec={sec} bos={bosMetni(yonetim.gizliGorevVar)} />}
      {yazabilir && gorunum !== 'tablo' && yonetim.gorevler.length > 0 && <p className="tc-prj-soluk">Toplu işlem için Liste görünümüne geçin.</p>}
      {iptalPenceresi}
      {form !== null && (
        <GorevFormu projeId={projeId} yonetim={yonetim} gorev={form === 'yeni' ? null : form} kapat={() => { formYaz(null); }} />
      )}
    </Kart>
  );
}

// 3905: görev başkalarına atanmışsa liste boş görünür ama proje boş değildir.
const bosMetni = (gizliVar: boolean): string => (gizliVar ? 'Bu projede sana görünen görev yok' : 'Bu projede görev yok');

function GorevPanosu({ gorevler, gun, sec, bos }: { gorevler: readonly Gorev[]; gun: string; sec: (g: Gorev) => void; bos: string }) {
  if (gorevler.length === 0) return <p className="tc-prj-soluk">{bos}</p>;
  return (
    <div className="tc-prj-pano">
      {GOREV_DURUMLARI.map((d) => {
        const sutun = gorevler.filter((g) => g.durum === d);
        return (
          <section key={d} className="tc-prj-pano-sutun" aria-label={GOREV_DURUM_METNI[d]}>
            <h3>{GOREV_DURUM_METNI[d]} ({sutun.length})</h3>
            {sutun.map((g) => {
              const icerik = (
                <>
                  <strong>{g.ad}</strong>
                  {g.hazirlikMaddesi !== null && <Rozet ton="bilgi">Emir görevi</Rozet>}
                  <span className="tc-prj-soluk">{atamaMetni(g.sorumluAd, g.yapanRolAd, 'Atanmadı')} · {tarihMetni(g.planBitis)}</span>
                  {g.onaylandi && <span className="tc-prj-soluk">Onaylandı</span>}
                  {gorevGecikiyor(g, gun) && <span className="tc-prj-gec">Gecikiyor</span>}
                  <Ilerleme deger={g.ilerleme} />
                </>
              );
              return <button key={g.id} type="button" className="tc-prj-pano-kart" onClick={() => { sec(g); }}>{icerik}</button>;
            })}
          </section>
        );
      })}
    </div>
  );
}

// 3458: rol görevinde kimin üstlendiği listede de görünür; adımı olan görevde ilerlemenin yanında adım sayısı ve kanıt zorunluluğu.
export function YapanMetni({ g }: { g: Pick<Gorev, 'sorumluAd' | 'yapanRolAd'> }) {
  if (g.yapanRolAd === null) return <>{atamaMetni(g.sorumluAd, null)}</>;
  return <span>{atamaMetni(null, g.yapanRolAd)} <span className="tc-prj-soluk">· {g.sorumluAd === null ? 'üstlenen yok' : `üstlenen ${g.sorumluAd}`}</span></span>;
}
export function GorevIlerlemesi({ g }: { g: Pick<Gorev, 'ilerleme' | 'adimToplam' | 'adimYapilan' | 'kanitZorunlu'> }) {
  return (
    <span className="tc-prj-ilerleme-hucre">
      <Ilerleme deger={g.ilerleme} />
      {(g.adimToplam > 0 || g.kanitZorunlu) && (
        <span className="tc-prj-soluk">
          {[g.adimToplam > 0 ? `${String(g.adimYapilan)}/${String(g.adimToplam)} adım` : null, g.kanitZorunlu ? 'kanıt ister' : null].filter(Boolean).join(' · ')}
        </span>
      )}
    </span>
  );
}
