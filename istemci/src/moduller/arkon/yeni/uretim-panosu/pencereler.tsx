import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Maint, Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { Dugme, Pencere, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { tarihMetni, tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { GeriCekPenceresi } from '../hazirlik/GeriCekPenceresi.tsx';
import { calisiyorMu, geriCekilebilir, topluGeriCekilebilir } from '../hazirlik/kurallar.ts';
import { geriCekMetni, paketleriGeriCek } from '../hazirlik/geri-cek.ts';
import { maddeSekmesi, SEKME_PARAMETRESI, TABLODAN } from '../hazirlik/HazirlikOzeti.ts';
import { GONDER_PARAMETRESI, ISLER_PARAMETRESI, KAYNAK_BEKLIYOR, TOPLU_PARAMETRESI, type TopluIslem } from '../hazirlik/toplu.ts';
import { Arizalar, PeriyodikBakim } from '../kalite/BakimSayfasi.tsx';
import { EksikSatiri } from '../pano/EksikIs.tsx';
import { OlaySatiri } from '../pano/OlaySatiri.tsx';
import { PlanliDuruslar } from '../pano/PlanliDuruslar.tsx';
import { Secmeli, useSoyle } from '../pano/ortak.tsx';
import { KOK, sayfaAdresi } from '../adresler.ts';
import { planKuyruguSaltMi } from '../cekirdek/yetki.ts';
import { useArkon, useBelgeler } from '../veri/baglam.ts';
import { gecenSure, isPaketiMi, oranDisi, planliDurusu, ustBilgisi, yapilanYok, YERSIZ, yuzde, type Satir, type YerBilgisi } from './kurallar.ts';
import { DURUM, HAL, Hal, durumu, durusNedeni, ekipAdi, gunSaat, hedefNotu, makineAdlari, paketMetni, satirAdi, vardiyaMetni } from './sutunlar.tsx';

// 4714: satırın penceresi. Tabloda sığmayan ayrıntı ve o makinenin ya da işin işlemleri buradadır; kayıtlar Bakım sayfasınınkidir.
function Alanlar({ l }: { l: readonly (readonly [string, ReactNode])[] }) {
  const dolu = l.filter(([, v]) => v != null && v !== '');
  return <dl>{dolu.map(([ad, v]) => <div key={ad}><dt>{ad}</dt><dd>{v}</dd></div>)}</dl>;
}
function Bolum({ baslik, children }: { baslik: string; children: ReactNode }) {
  return <section aria-label={baslik}><h3>{baslik}</h3>{children}</section>;
}
const durumRozeti = (s: Pick<Satir, 'is' | 'ust'>) => { const d = durumu(s); return d === null ? null : <Rozet ton={DURUM[d]!.ton}>{DURUM[d]!.ad}</Rozet>; };
// Karar bekleyen parça kalite oranına girmez; adedi oranın yanında yazılır.
const kaliteMetni = (o: YerBilgisi['oee']): string =>
  [yuzde(o?.kalite), (o?.kararBekleyen ?? 0) > 0 ? `${String(o!.kararBekleyen)} parça karar bekliyor` : null].filter((x) => x !== null).join(' · ');
const hedefMetni = (s: Satir): string | null => (s.hedef === null ? null : [...(yapilanYok(s.hedef) ? [] : [`${String(s.hedef.yapilan)} / ${s.hedef.planlanan === null ? '—' : String(s.hedef.planlanan)}`]), ...oranDisi(s.hedef), ...(hedefNotu(s.hedef) === null ? [] : [hedefNotu(s.hedef)!])].join(' · '));
// Sıra tek yerde, Sıra sekmesinde değişir.
function SiraBagi() {
  const { acilabilir, sayfaGorunur } = useArkon();
  const islemler = useOturum().data?.islemler ?? [];
  // Yalnız Kuyruk yetkisiyle gören sırayı değiştiremez.
  return acilabilir('planlama') && !planKuyruguSaltMi(islemler, sayfaGorunur('planlama')) ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={sayfaAdresi('planlama')}><Simge ad="list" boyut="k" />Sırayı değiştir</Link> : null;
}

function BakimKayitlari({ makine }: { makine: { kod: string; istasyon: string } }) {
  const soyle = useSoyle();
  const { liste, yenile } = useBelgeler<Maint>('maint');
  return (
    <>
      <Bolum baslik="Arızalar"><Arizalar liste={liste} yenile={yenile} soyle={soyle} makine={makine} /></Bolum>
      <Bolum baslik="Periyodik bakım"><PeriyodikBakim liste={liste} yenile={yenile} soyle={soyle} makine={makine} /></Bolum>
    </>
  );
}

type Sapma = NonNullable<UretimPanosuCevabi['sapma']>;
function Olaylar({ sapma, isEmriId }: { sapma: Sapma; isEmriId?: number }) {
  const kalan = <T extends { isEmriId: number | null }>(l: readonly T[]) => (isEmriId === undefined ? l : l.filter((o) => o.isEmriId === isEmriId));
  return <div>{kalan(sapma.eksikIsler).map((o) => <EksikSatiri key={`e${String(o.id)}`} o={o} />)}{kalan(sapma.olaylar).map((o) => <OlaySatiri key={`o${String(o.id)}`} o={o} />)}</div>;
}
// İşe bağlı olmayan olay (güncel olmayan plan, geciken emir, kayıtsız istasyon) tabloda satır bulamaz; hepsi burada görünür.
export function SapmaPenceresi({ sapma, kapat }: { sapma: Sapma; kapat: () => void }) {
  const bolumler = [
    { baslik: 'Plan ve kayıt eksikleri', adet: sapma.eksikIsler.length, bos: 'Plan gerisi, kayıtsız gün, yarım ya da geciken iş yok.', l: { olaylar: [], eksikIsler: sapma.eksikIsler } },
    { baslik: 'Zaman', adet: sapma.olaylar.length, bos: 'Geç giriş, girdi gecikmesi ya da teslim riski yok.', l: { olaylar: sapma.olaylar, eksikIsler: [] } },
  ];
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Açık sapmalar">
      <div className="tc-up-ayrinti">
        {bolumler.map((b) => <Bolum key={b.baslik} baslik={`${b.baslik} (${String(b.adet)})`}>{b.adet === 0 ? <p className="tc-up-not">{b.bos}</p> : <Olaylar sapma={{ isler: [], ...b.l }} />}</Bolum>)}
      </div>
    </Pencere>
  );
}

function Cagrilar({ l, simdi }: { l: YerBilgisi['cagrilar']; simdi: number }) {
  return (
    <ul className="tc-up-maddeler">
      {l.map((x) => (
        <li key={x.id}>
          <span className="tc-up-cagri">
            <b>{ekipAdi(x.ekip)}</b>{x.not === null ? null : <span>{x.not}</span>}
            <small>{[x.acan === null ? null : `Açan ${x.acan}`, x.ustlenildi ? `Üstlenen ${x.ustlenen ?? 'bilinmiyor'}` : 'Üstlenilmedi'].filter(Boolean).join(' · ')}</small>
          </span>
          <span><Hal ton={x.yukseltildi ? 'stop' : 'hold'} simge="bell">{gecenSure(x.acilis, simdi)}{x.yukseltildi ? ', yükseltildi' : ''}</Hal></span>
        </li>
      ))}
    </ul>
  );
}

// Makinenin ya da makinesiz istasyonun penceresi.
export function MakinePenceresi({ c, s, simdi, kapat, isAc }: { c: UretimPanosuCevabi; s: Satir; simdi: number; kapat: () => void; isAc: (isEmriId: number) => void }) {
  const m = s.ust.makine;
  const b = ustBilgisi(c, s.ust)!;
  const d = s.ust.durum;
  const durus = planliDurusu(s.ust);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${s.ust.kod} · ${m?.ad ?? s.ust.istasyon!.ad}`}>
      <div className="tc-up-ayrinti">
        {m === null && durus === null ? null : <Bolum baslik="Şu an">
          <Alanlar l={[
            ['Durum', durumRozeti(s)], ['Süre', gecenSure(d?.beri ?? null, simdi)], ['Neden', durusNedeni(s)], ['Operatör', m?.kisiler.map((k) => k.ad).join(', ')], ['Yapılan / hedef', hedefMetni(s)], ['Vardiya', vardiyaMetni(s.ust.kaynak)],
            ['Bugün hatalı', d?.bugunHatali], ['OEE', yuzde(b.oee?.oee)], ['Kullanılabilirlik', yuzde(b.oee?.kullanilabilirlik)], ['Performans', yuzde(b.oee?.performans)], ['Kalite', kaliteMetni(b.oee)],
            ['Planlı duruş', durus === null ? null : `${durus.baslik} · ${gunSaat(durus.baslangic) ?? ''} – ${gunSaat(durus.bitis) ?? ''}`],
          ]} />
        </Bolum>}
        {b.cagrilar.length === 0 ? null : <Bolum baslik="Açık çağrılar"><Cagrilar l={b.cagrilar} simdi={simdi} /></Bolum>}
        {s.ust.istasyon?.id === YERSIZ && s.ust.isler.length === 0 ? null : <Bolum baslik={s.ust.istasyon?.id === YERSIZ ? 'Planlamada kaynak bekleyen işler' : 'Sıradaki işler'}>
          {s.ust.isler.length === 0 ? <p className="tc-up-not">{m === null ? 'Bu istasyonda' : 'Bu makinede'} iş yok.</p> : (
            <ol className="tc-up-sira">
              {s.ust.isler.map((i) => (
                <li key={i.isEmriId}><button type="button" onClick={() => isAc(i.isEmriId)}><b className="tc-up-mono">{i.emirNo}</b> OP {i.opNo} · {i.parcaAd ?? i.opAd}</button>{durumRozeti({ is: i, ust: s.ust })}</li>
              ))}
            </ol>
          )}
          {s.ust.istasyon?.id === YERSIZ ? null : <div className="tc-up-dugmeler"><SiraBagi /></div>}
        </Bolum>}
        {c.bakim === null || m === null ? null : <BakimKayitlari makine={{ kod: m.kod, istasyon: m.istasyon }} />}
      </div>
    </Pencere>
  );
}

export function IsPenceresi({ c, s, kapat, geriCek }: { c: UretimPanosuCevabi; s: Satir; kapat: () => void; geriCek: (() => void) | null }) {
  const { acilabilir } = useArkon();
  const islemler = useOturum().data?.islemler ?? [];
  const i = s.is!;
  const h = s.hazirlik;
  const maddeler = h?.maddeler.filter((m) => m.hal !== 'gerekmez') ?? [];
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${satirAdi(s)} · ${i.opAd}`}>
      <div className="tc-up-ayrinti">
        <Bolum baslik="İş">
          <Alanlar l={[
            ['Durum', durumRozeti(s)], ['Bekleme nedeni', i.bekleme], ['Parça', i.parcaAd], ['Parça no', i.parcaNo], ['Makine', makineAdlari(c, s) ?? (i.istasyon === null ? KAYNAK_BEKLIYOR : `${i.istasyon}, makinesi belli değil`)], ['Operatör', i.kisiler.map((k) => k.ad).join(', ')],
            ['Başlar', i.baslar === null ? null : tarihSaatMetni(i.baslar)], ['Biter', i.biter === null ? null : tarihSaatMetni(i.biter)], ['Termin', i.termin === null ? null : i.gecikecek ? <Hal ton="stop" simge="clock">{tarihMetni(i.termin)}, plan bitişi sonra</Hal> : tarihMetni(i.termin)],
            ['Biten / adet', `${String(i.biten)} / ${String(i.adet)}`], ['Hatalı', i.hatali], ['Yapılan / hedef', hedefMetni(s)],
          ]} />
        </Bolum>
        {s.sapma === null || c.sapma === null ? null : <Bolum baslik="Açık sapmalar"><Olaylar sapma={c.sapma} isEmriId={i.isEmriId} /></Bolum>}
        {h === null ? null : (
          <Bolum baslik="Hazırlık">
            <Alanlar l={[['Paket', paketMetni(h) ?? 'Yok'], ['Kontrol planı', h.kontrolPlani === null ? null : h.kontrolPlani === 'bagli' ? 'Bağlı' : 'Bağlı değil']]} />
            <ul className="tc-up-maddeler">
              {maddeler.map((m) => {
                const bilgi = HAZIRLIK_MADDE_BILGISI[m.madde];
                // Gönderme bu pencerenin kendi düğmesindedir.
                const git = m.madde !== 'yayin' && (m.hal === 'eksik' || m.hal === 'uyari') && bilgi.git !== null && islemler.some((x) => x === bilgi.git!.islem) ? bilgi.git : null;
                return <li key={m.madde}><span>{bilgi.ad}</span><span>{git === null ? null : <Link to={git.yol}>{git.ad}</Link>}<Hal ton={HAL[m.hal]!.ton} simge={HAL[m.hal]!.simge}>{HAL[m.hal]!.ad}</Hal></span></li>;
              })}
            </ul>
          </Bolum>
        )}
        <div className="tc-up-dugmeler">
          {h !== null && acilabilir('hazirlik') ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={hazirlikAdresi(i.isEmriId)} state={TABLODAN}><Simge ad="edit" boyut="k" />Hazırlığı aç</Link> : null}
          {islemler.some((x) => x === 'sayfa.uretim-emirleri') ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/uretim-emirleri/${String(i.emirId)}`}><Simge ad="layers" boyut="k" />Emri aç</Link> : null}
          <SiraBagi />
          {geriCek === null ? null : <Dugme simge="rotate" onClick={geriCek}>Terminalden geri çek</Dugme>}
        </div>
      </div>
    </Pencere>
  );
}
export const hazirlikAdresi = (isEmriId: number, madde?: HazirlikMaddesi): string =>
  `${sayfaAdresi('hazirlik', `tmi-ie-${String(isEmriId)}`)}${madde === undefined ? '' : `?${SEKME_PARAMETRESI}=${maddeSekmesi(madde)}`}`;
// Gönderme penceresi Hazırlık'ındır (4711): denetimi ve onayları bir yerde kalır, bölünmüş işin bütün paylarını birlikte gönderir.
const PENCERE_ADRESI = `${KOK}/hazirlik`;
export const gonderAdresi = (isler: readonly number[]): string => `${PENCERE_ADRESI}?${GONDER_PARAMETRESI}=${isler.join(',')}`;
export const topluAdresi = (islem: TopluIslem, isler: readonly number[]): string => `${PENCERE_ADRESI}?${TOPLU_PARAMETRESI}=${islem}&${ISLER_PARAMETRESI}=${isler.join(',')}`;

/* ---------------- Terminalden geri çekme ---------------- */
// Bölünmüş işin her parçası ayrı pakettir; pencere hepsini adıyla yazar. Pencere açıkken başlayan iş çekilmez.
// Birden çok iş seçildiyse başlamış iş pencereye girmez, sayısı söylenir.
export function useGeriCek(bitti: (cekilen: boolean) => void): { sor: (isler: readonly number[]) => void; pencere: ReactNode } {
  const { depo, yetkiVar } = useArkon();
  const soyle = useSoyle();
  const [sorulan, sorulanYaz] = useState<{ l: Pkg[]; sonuclar: Record<string, Result> } | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const sor = async (isler: readonly number[]) => {
    try {
      const [pk, rs] = await Promise.all([depo.DB.all('pkgs'), depo.DB.all('results')]);
      const sonuclar = Object.fromEntries((rs as Result[]).map((r) => [r.id, r]));
      const uyan = (p: Pkg): boolean => (isler.length > 1 ? topluGeriCekilebilir(p, sonuclar[p.id]) : geriCekilebilir(p) && !calisiyorMu(sonuclar[p.id]));
      const kimin = new Map(isler.map((id) => [id, (pk as Pkg[]).filter((p) => isPaketiMi(p.id, id) && uyan(p))]));
      const l = [...kimin.values()].flat(), atlanan = [...kimin.values()].filter((x) => x.length === 0).length;
      if (l.length === 0) { soyle(isler.length === 1 ? 'Bu iş artık terminalde beklemiyor.' : 'Seçilen işler artık terminalde beklemiyor.', 'bilgi'); bitti(false); return; }
      if (atlanan > 0) soyle(`${String(atlanan)} iş atlandı: artık terminalde beklemiyor`, 'bilgi');
      sorulanYaz({ l, sonuclar });
    } catch { soyle('İşin terminal kaydı okunamadı, tekrar deneyin.', 'hata'); }
  };
  const onayla = async (l: readonly Pkg[]) => {
    if (!yetkiVar('pkg.publish')) return;
    mesgulYaz(true);
    try {
      const s = await paketleriGeriCek(depo, l, true);
      soyle(geriCekMetni(l.length, s), s.hata > 0 ? 'hata' : s.atlanan > 0 ? 'bilgi' : 'tamam');
    } finally { mesgulYaz(false); sorulanYaz(null); bitti(true); }
  };
  return {
    sor: (isler) => { void sor(isler); },
    pencere: <GeriCekPenceresi paketler={sorulan?.l ?? null} sonuclar={sorulan?.sonuclar ?? BOS_SONUC} mesgul={mesgul} kapat={() => sorulanYaz(null)} onayla={(l) => { void onayla(l); }} />,
  };
}
const BOS_SONUC = {};

/* ---------------- Bütün makinelerin bakımı ve duruşları ---------------- */
type BakimBolumu = 'ariza' | 'plan' | 'durus';
export function BakimPenceresi({ bakim, durus, kapat }: { bakim: boolean; durus: boolean; kapat: () => void }) {
  const soyle = useSoyle();
  const { liste, yenile } = useBelgeler<Maint>('maint');
  const bolumler = useMemo(() => [
    ...(bakim ? [{ k: 'ariza' as const, etiket: 'Arızalar' }, { k: 'plan' as const, etiket: 'Periyodik bakım' }] : []), ...(durus ? [{ k: 'durus' as const, etiket: 'Planlı duruşlar' }] : []),
  ], [bakim, durus]);
  const [bolum, bolumYaz] = useState<BakimBolumu>(bolumler[0]!.k);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik="Bakım ve planlı duruşlar">
      <div className="tc-up-ayrinti">
        <Secmeli<BakimBolumu> etiket="Bölüm" deger={bolum} degistir={bolumYaz} secenekler={bolumler} />
        {bolum === 'ariza' ? <Arizalar liste={liste} yenile={yenile} soyle={soyle} /> : bolum === 'plan' ? <PeriyodikBakim liste={liste} yenile={yenile} soyle={soyle} /> : <PlanliDuruslar />}
      </div>
    </Pencere>
  );
}
