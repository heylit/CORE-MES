import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Maint, Pkg, Result } from '../../../../../../arkon/shared/model.ts';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { Dugme, Pencere, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { GeriCekPenceresi } from '../hazirlik/GeriCekPenceresi.tsx';
import { calisiyorMu, geriCekilebilir } from '../hazirlik/kurallar.ts';
import { geriCekMetni, paketleriGeriCek } from '../hazirlik/geri-cek.ts';
import { GONDER_PARAMETRESI } from '../hazirlik/toplu.ts';
import { Arizalar, PeriyodikBakim } from '../kalite/BakimSayfasi.tsx';
import { PlanliDuruslar } from '../pano/PlanliDuruslar.tsx';
import { Secmeli, useSoyle } from '../pano/ortak.tsx';
import { sayfaAdresi } from '../adresler.ts';
import { useArkon, useBelgeler } from '../veri/baglam.ts';
import { gecenSure, isPaketiMi, makineBilgisi, sapmaMetni, yuzde, type Satir } from './kurallar.ts';
import { DURUM, HAL, Hal, PAKET, durumu, ekipAdi, gunSaat, makineAdlari, satirAdi } from './sutunlar.tsx';

// 4714: satırın penceresi. Tabloda sığmayan ayrıntı ve o makinenin ya da işin işlemleri buradadır; kayıtlar Bakım sayfasınınkidir.
function Alanlar({ l }: { l: readonly (readonly [string, ReactNode])[] }) {
  const dolu = l.filter(([, v]) => v != null && v !== '');
  return <dl>{dolu.map(([ad, v]) => <div key={ad}><dt>{ad}</dt><dd>{v}</dd></div>)}</dl>;
}
function Bolum({ baslik, children }: { baslik: string; children: ReactNode }) {
  return <section aria-label={baslik}><h3>{baslik}</h3>{children}</section>;
}
const durumRozeti = (s: Pick<Satir, 'is' | 'ust'>) => { const d = durumu(s); return d === null ? null : <Rozet ton={DURUM[d]!.ton}>{DURUM[d]!.ad}</Rozet>; };
const hedefMetni = (s: Satir): string | null => (s.hedef === null ? null : `${String(s.hedef.yapilan)} / ${s.hedef.planlanan === null ? '—' : String(s.hedef.planlanan)}`);
// Sıra tek yerde, Kuyruk sekmesinde değişir.
function SiraBagi() {
  const { acilabilir } = useArkon();
  return acilabilir('planlama') ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={sayfaAdresi('planlama')}><Simge ad="list" boyut="k" />Sırayı değiştir</Link> : null;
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

export function MakinePenceresi({ c, s, simdi, kapat, isAc }: { c: UretimPanosuCevabi; s: Satir; simdi: number; kapat: () => void; isAc: (isEmriId: number) => void }) {
  const m = s.ust.makine!;
  const b = makineBilgisi(c, m);
  const d = s.ust.durum;
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${m.kod} · ${m.ad}`}>
      <div className="tc-up-ayrinti">
        <Bolum baslik="Şu an">
          <Alanlar l={[
            ['Durum', durumRozeti(s)], ['Süre', gecenSure(d?.beri ?? null, simdi)], ['Neden', d?.neden], ['Operatör', m.kisiler.map((k) => k.ad).join(', ')], ['Yapılan / hedef', hedefMetni(s)],
            ['Bugün hatalı', d?.bugunHatali], ['OEE', yuzde(b.oee?.oee)], ['Kullanılabilirlik', yuzde(b.oee?.kullanilabilirlik)], ['Performans', yuzde(b.oee?.performans)], ['Kalite', yuzde(b.oee?.kalite)],
            ['Planlı duruş', d?.planliDurus ? `${d.planliDurus.baslik} · ${gunSaat(d.planliDurus.baslangic) ?? ''} – ${gunSaat(d.planliDurus.bitis) ?? ''}` : null],
            ['Açık çağrı', b.cagrilar.length === 0 ? null : b.cagrilar.map((x) => `${ekipAdi(x.ekip)} ${gecenSure(x.acilis, simdi) ?? ''}`).join(', ')],
          ]} />
        </Bolum>
        <Bolum baslik="Sıradaki işler">
          {s.ust.isler.length === 0 ? <p className="tc-up-not">Bu makinede iş yok.</p> : (
            <ol className="tc-up-sira">
              {s.ust.isler.map((i) => (
                <li key={i.isEmriId}><button type="button" onClick={() => isAc(i.isEmriId)}><b className="tc-up-mono">{i.emirNo}</b> OP {i.opNo} · {i.parcaAd ?? i.opAd}</button>{durumRozeti({ is: i, ust: s.ust })}</li>
              ))}
            </ol>
          )}
          <div className="tc-up-dugmeler"><SiraBagi /></div>
        </Bolum>
        {c.bakim === null ? null : <BakimKayitlari makine={{ kod: m.kod, istasyon: m.istasyon }} />}
      </div>
    </Pencere>
  );
}

export function IsPenceresi({ c, s, kapat, geriCek }: { c: UretimPanosuCevabi; s: Satir; kapat: () => void; geriCek: (() => void) | null }) {
  const { acilabilir } = useArkon();
  const islemler = useOturum().data?.islemler ?? [];
  const i = s.is!;
  const h = s.hazirlik;
  const olaylar = c.sapma === null ? [] : [...c.sapma.olaylar, ...c.sapma.eksikIsler].filter((o) => o.isEmriId === i.isEmriId);
  const maddeler = h?.maddeler.filter((m) => m.hal !== 'gerekmez') ?? [];
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`${satirAdi(s)} · ${i.opAd}`}>
      <div className="tc-up-ayrinti">
        <Bolum baslik="İş">
          <Alanlar l={[
            ['Durum', durumRozeti(s)], ['Bekleme nedeni', i.bekleme], ['Parça', i.parcaAd], ['Parça no', i.parcaNo], ['Makine', makineAdlari(c, s) ?? `${i.istasyon}, makinesi belli değil`], ['Operatör', i.kisiler.map((k) => k.ad).join(', ')],
            ['Başlar', gunSaat(i.baslar)], ['Biter', gunSaat(i.biter)], ['Termin', i.termin === null ? null : i.gecikecek ? <Hal ton="stop" simge="clock">{tarihMetni(i.termin)}, plan bitişi sonra</Hal> : tarihMetni(i.termin)],
            ['Biten / adet', `${String(i.biten)} / ${String(i.adet)}`], ['Hatalı', i.hatali], ['Yapılan / hedef', hedefMetni(s)],
            ['Sapma', s.sapma === null ? null : <Hal ton="stop">{sapmaMetni(s.sapma)}{olaylar.length > 1 ? `, ${String(olaylar.length)} olay` : ''}</Hal>],
          ]} />
        </Bolum>
        {h === null ? null : (
          <Bolum baslik="Hazırlık">
            <Alanlar l={[['Paket', h.paket === null ? 'Yok' : PAKET[h.paket]], ['Kontrol planı', h.kontrolPlani === null ? null : h.kontrolPlani === 'bagli' ? 'Bağlı' : 'Bağlı değil']]} />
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
          {h !== null && acilabilir('hazirlik') ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={hazirlikAdresi(i.isEmriId)}><Simge ad="edit" boyut="k" />Hazırlığı aç</Link> : null}
          {islemler.some((x) => x === 'sayfa.uretim-emirleri') ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to={`/uretim-emirleri/${String(i.emirId)}`}><Simge ad="layers" boyut="k" />Emri aç</Link> : null}
          <SiraBagi />
          {geriCek === null ? null : <Dugme simge="rotate" onClick={geriCek}>Terminalden geri çek</Dugme>}
        </div>
      </div>
    </Pencere>
  );
}
export const hazirlikAdresi = (isEmriId: number): string => sayfaAdresi('hazirlik', `tmi-ie-${String(isEmriId)}`);
// Gönderme penceresi Hazırlık'ındır (4711): denetimi ve onayları bir yerde kalır, bölünmüş işin bütün paylarını birlikte gönderir.
export const gonderAdresi = (isEmriId: number): string => `${sayfaAdresi('hazirlik')}?${GONDER_PARAMETRESI}=${String(isEmriId)}`;

/* ---------------- Terminalden geri çekme ---------------- */
// Bölünmüş işin her parçası ayrı pakettir; pencere hepsini adıyla yazar. Pencere açıkken başlayan iş çekilmez.
export function useGeriCek(bitti: () => void): { sor: (isEmriId: number) => void; pencere: ReactNode } {
  const { depo, yetkiVar } = useArkon();
  const soyle = useSoyle();
  const [sorulan, sorulanYaz] = useState<{ l: Pkg[]; sonuclar: Record<string, Result> } | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const sor = async (isEmriId: number) => {
    try {
      const [pk, rs] = await Promise.all([depo.DB.all('pkgs'), depo.DB.all('results')]);
      const sonuclar = Object.fromEntries((rs as Result[]).map((r) => [r.id, r]));
      const l = (pk as Pkg[]).filter((p) => isPaketiMi(p.id, isEmriId) && geriCekilebilir(p) && !calisiyorMu(sonuclar[p.id]));
      if (l.length === 0) { soyle('Bu iş artık terminalde beklemiyor.', 'bilgi'); bitti(); return; }
      sorulanYaz({ l, sonuclar });
    } catch { soyle('İşin terminal kaydı okunamadı, tekrar deneyin.', 'hata'); }
  };
  const onayla = async (l: readonly Pkg[]) => {
    if (!yetkiVar('pkg.publish')) return;
    mesgulYaz(true);
    try {
      const s = await paketleriGeriCek(depo, l, true);
      soyle(geriCekMetni(l.length, s), s.hata > 0 ? 'hata' : s.atlanan > 0 ? 'bilgi' : 'tamam');
    } finally { mesgulYaz(false); sorulanYaz(null); bitti(); }
  };
  return {
    sor: (id) => { void sor(id); },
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
