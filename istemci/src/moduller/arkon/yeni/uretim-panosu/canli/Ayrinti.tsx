import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { UseQueryResult } from '@tanstack/react-query';
import type { PanoIsi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { AcilirBolum, Dugme, DurumKutusu, Pencere, Simge } from '../../../../../ortak/arayuz/index.ts';
import { useOturum } from '../../../../../ortak/veri/oturum.ts';
import { tarihMetni } from '../../../../../ortak/veri/zaman-metni.ts';
import { gecenSure, ustBilgisi, yuzde } from '../kurallar.ts';
import { BakimKayitlari, SiraBagi } from '../pencereler.tsx';
import { ekipAdi } from '../sutunlar.tsx';
import { useIsAdimlari, useMakineCizelgeleri } from '../veri.ts';
import { Cizelge, DurusListesi } from './Cizelge.tsx';
import { beklemesi, calisanMetni, isAdi, kisaAn, projeAdi, type CanliCevap, type KisiKutusu, type Kutucuk } from './kurallar.ts';
import { Damga, Halka, MakineBandi } from './parcalar.tsx';

// Hâl, sayılar ve künye duvarla aynı cevaptandır; yalnız çizelge ve adımlar kart açılınca okunur.
function Bolum({ baslik, not, children }: { baslik: string; not?: string | undefined; children: ReactNode }) {
  return <section className="tc-cn-bolum" aria-label={baslik}><h3>{baslik}{not === undefined ? null : <small>{not}</small>}</h3>{children}</section>;
}
function Olcu({ ad, deger, not, ton }: { ad: string; deger: ReactNode; not?: string | null | undefined; ton?: 'stop' | 'hold' | undefined }) {
  return <div className="tc-cn-olcu" data-ton={ton}><small>{ad}</small><b>{deger}</b>{not == null ? null : <span>{not}</span>}</div>;
}
// Okunamayan parça yerinde yazar; pencerenin kalanı durur.
function Okunan<T>({ q, ne, children }: { q: UseQueryResult<T>; ne: string; children: (d: T) => ReactNode }) {
  if (q.data !== undefined) return children(q.data);
  return q.isError ? <DurumKutusu durum="hata" mesaj={`${ne} okunamadı.`} yenile={() => { void q.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
}

const planaGore = (fark: number | null): string | null => (fark === null ? null : fark === 0 ? 'Planında' : fark < 0 ? `Plandan ${String(-fark)} geride` : `Plandan ${String(fark)} önde`);
// Açık işin künyesi ve ilerlemesi. kutu null: iş makineye ya da istasyon kutusuna bağlanamıyor. gunluk: makinenin bugünkü hedefi de yazılır.
function IsBasi({ c, is, kutu, simdi, gunluk = false }: { c: CanliCevap; is: PanoIsi; kutu: Kutucuk | null; simdi: number; gunluk?: boolean }) {
  const islemler = useOturum().data?.islemler ?? [];
  const h = gunluk ? kutu?.ust.hedef ?? null : null;
  const fark = kutu?.ust.kaynak?.planaGore ?? null;
  const sonSayim = kutu === null ? undefined : kutu.sonSayim;
  return (
    <>
      <div className="tc-cn-isbasi">
        <Halka is={is} buyuk />
        <div>
          <h2>{is.parcaAd ?? is.opAd}</h2>
          <dl>
            <div><dt>İş emri</dt><dd>{islemler.some((x) => x === 'sayfa.uretim-emirleri') ? <Link to={`/uretim-emirleri/${String(is.emirId)}`}>{is.emirNo}</Link> : is.emirNo}</dd></div>
            <div><dt>Proje</dt><dd>{projeAdi(c, is.emirId) ?? 'Projesiz'}</dd></div>
            <div><dt>Yapılan iş</dt><dd>OP {is.opNo} {is.opAd}</dd></div>
            <div><dt>Parça no</dt><dd>{is.parcaNo ?? '—'}</dd></div>
          </dl>
        </div>
      </div>
      <div className="tc-cn-olculer">
        <Olcu ad="Biten" deger={<>{is.biten}<i> / {is.adet}</i></>} not={`${String(Math.max(0, is.adet - is.biten))} parça kaldı`} />
        {h === null || h.planlanan === null ? null : <Olcu ad="Bugünkü hedef" deger={<>{h.yapilan}<i> / {h.planlanan}</i></>} not={planaGore(fark)} ton={fark !== null && fark < 0 ? 'hold' : undefined} />}
        <Olcu ad="Plan bitişi" deger={is.biter === null ? '—' : kisaAn(is.biter, simdi)} not={is.termin === null ? 'Termin yok' : `Termin ${tarihMetni(is.termin)}`} ton={is.gecikecek === true ? 'stop' : undefined} />
        <Olcu ad="Hatalı" deger={is.hatali} not={sonSayim === undefined ? null : sonSayim === null ? 'Sayım yok' : `Son sayım ${gecenSure(sonSayim, simdi) ?? ''} önce`} ton={is.hatali > 0 ? 'stop' : undefined} />
      </div>
    </>
  );
}
// İş emrinin bütün adımları: süreç nerede.
function Adimlar({ is }: { is: PanoIsi }) {
  const q = useIsAdimlari(is.isEmriId);
  const l = q.data?.adimlar ?? [];
  if (q.isSuccess && l.length === 0) return null;
  return (
    <Bolum baslik="İş emrinin adımları" not={q.data === undefined ? undefined : `${String(l.filter((a) => a.durum === 'tamam').length)} / ${String(l.length)} adım bitti`}>
      <Okunan q={q} ne="Adımlar">{(d) => (
        <ol className="tc-cn-adimlar">
          {d.adimlar.map((a) => (
            <li key={a.isEmriId} data-durum={a.durum} aria-current={a.isEmriId === is.isEmriId ? 'step' : undefined}>
              <span className="tc-cn-adim-no">{a.durum === 'tamam' ? <Simge ad="check" boyut="k" /> : a.opNo}</span>
              <b title={a.ad}>{a.ad}</b><small>{a.fason ? 'Fason' : a.yer ?? 'Yeri belli değil'}</small><small>{a.adet === null ? `${String(a.biten)} adet` : `${String(a.biten)} / ${String(a.adet)}`}</small>
            </li>
          ))}
        </ol>
      )}</Okunan>
    </Bolum>
  );
}
function Siradakiler({ c, k, simdi }: { c: CanliCevap; k: Kutucuk; simdi: number }) {
  const l = k.ust.isler.filter((i) => i.isEmriId !== k.is?.isEmriId && i.durum !== 'calisiyor');
  return (
    <Bolum baslik="Sıradaki işler">
      {l.length === 0 ? <p className="tc-cn-soluk">Sırada iş yok.</p> : (
        <ol className="tc-cn-siradakiler">
          {l.map((i, n) => (
            <li key={i.isEmriId}><span className="tc-cn-adim-no">{n + 1}</span><span><b>{isAdi(i)}</b><small>{[i.emirNo, projeAdi(c, i.emirId)].filter(Boolean).join(' · ')}</small></span><span><b>{i.baslar === null ? '—' : kisaAn(i.baslar, simdi)}</b><small>{beklemesi(i) ?? `${String(i.adet)} adet`}</small></span></li>
          ))}
        </ol>
      )}
      <div className="tc-up-dugmeler"><SiraBagi /></div>
    </Bolum>
  );
}
interface Gezinme { kacinci: string; onceki: () => void; sonraki: () => void }
function Gezin({ onceki, sonraki, kacinci }: Gezinme) {
  return <span className="tc-cn-gezin"><small>{kacinci}</small><Dugme simge="chev-left" onClick={onceki} aria-label="Önceki kart" title="Önceki kart" /><Dugme simge="chev-right" onClick={sonraki} aria-label="Sonraki kart" title="Sonraki kart" /></span>;
}
const isleri = (c: CanliCevap): ReadonlyMap<number, PanoIsi> => new Map(c.isler.map((i) => [i.isEmriId, i]));

function MakineGunu({ c, k, simdi }: { c: CanliCevap; k: Kutucuk & { ust: { makine: { id: number } } }; simdi: number }) {
  const [q] = useMakineCizelgeleri([k.ust.makine.id]);
  const n = q!.data?.duruslar.length;
  return (
    <Bolum baslik="Bugünün çizelgesi" not={n === undefined ? undefined : n === 0 ? 'Duruş yok' : `${String(n)} duruş`}>
      <Okunan q={q!} ne="Çizelge">{(d) => <><Cizelge satirlar={[{ anahtar: k.ust.anahtar, kod: k.kod, c: d }]} isler={isleri(c)} suren={new Set(k.is === null ? [] : [k.is.isEmriId])} simdi={simdi} ac={() => undefined} /><DurusListesi c={d} simdi={simdi} /></>}</Okunan>
    </Bolum>
  );
}
const makineliMi = (k: Kutucuk): k is Kutucuk & { ust: { makine: { id: number } } } => k.ust.makine !== null;

type Ortak = Gezinme & { c: CanliCevap; simdi: number; kapat: () => void };
export function MakineAyrintisi({ c, k, simdi, kapat, kisiler, kisiAc, ...gezinme }: Ortak & { k: Kutucuk; kisiler: readonly KisiKutusu[]; kisiAc: (id: number) => void }) {
  const b = ustBilgisi(c, k.ust);
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={k.ust.makine === null ? `${k.kod} · ${k.ad}` : `${k.kod} · ${k.istasyon}`}>
      <div className="tc-cn-ay" data-grup={k.grup} data-hal={k.hal}>
        <div className="tc-cn-ay-bas"><MakineBandi k={k} /><Gezin {...gezinme} /></div>
        {k.tezgahSuruyor ? <p className="tc-cn-cagri"><Simge ad="alert" boyut="k" /><b>Tezgâh çalışıyor</b><span>Kayıtta iş duruyor.</span></p> : null}
        {(b?.cagrilar ?? []).map((x) => (
          <p key={x.id} className="tc-cn-cagri"><Simge ad="bell" boyut="k" /><b>{ekipAdi(x.ekip)} çağrısı {gecenSure(x.acilis, simdi)}</b><span>{[x.ustlenildi ? `Üstlenen ${x.ustlenen ?? 'bilinmiyor'}` : 'Üstlenilmedi', x.yukseltildi ? 'yükseltildi' : null, x.not, x.acan === null ? null : `Açan ${x.acan}`].filter(Boolean).join(' · ')}</span></p>
        ))}
        <div className="tc-cn-ay-iki">
          <div>
            {k.is === null ? <Bolum baslik="Açık iş yok"><p className="tc-cn-soluk">{k.hal === 'kayitsiz' ? 'Tezgâh çalışıyor ama terminalde açık iş yok.' : k.siradaki === null ? 'Sırada bekleyen iş de yok.' : `Sırada ${isAdi(k.siradaki)} var.`}</p></Bolum>
              : <IsBasi c={c} is={k.is} kutu={k} simdi={simdi} gunluk />}
          </div>
          <div>
            <Bolum baslik="Çalışan" not={k.calisanHali === 'belirsiz' ? 'Kimin hangi makinede olduğu belli değil' : undefined}>
              {k.calisanlar.length === 0 ? <p className="tc-cn-soluk">{k.calisanHali === 'bilinmiyor' ? 'İş kişisiz başlatılmış, kim olduğu bilinmiyor.' : calisanMetni(k) ?? 'Şu an çalışan kişi yok.'}</p> : k.calisanlar.map((x) => {
                const kisi = kisiler.find((y) => y.kisi.id === x.id);
                return <button key={x.id} type="button" className="tc-cn-kisi-dugme" disabled={kisi === undefined} onClick={() => kisiAc(x.id)}><Damga ad={x.ad} /><span><b>{x.ad}</b><small>{kisi?.kisi.gorev}</small></span><Simge ad="chev-right" boyut="k" /></button>;
              })}
            </Bolum>
            <Siradakiler c={c} k={k} simdi={simdi} />
          </div>
        </div>
        {makineliMi(k) ? <MakineGunu key={k.ust.anahtar} c={c} k={k} simdi={simdi} /> : null}
        {k.is === null ? null : <Adimlar key={k.is.isEmriId} is={k.is} />}
        {b?.oee == null ? null : <Bolum baslik="Bugünün verimi"><div className="tc-cn-olculer"><Olcu ad="OEE" deger={yuzde(b.oee.oee) ?? '—'} /><Olcu ad="Kullanılabilirlik" deger={yuzde(b.oee.kullanilabilirlik) ?? '—'} /><Olcu ad="Performans" deger={yuzde(b.oee.performans) ?? '—'} /><Olcu ad="Kalite" deger={yuzde(b.oee.kalite) ?? '—'} not={b.oee.kararBekleyen > 0 ? `${String(b.oee.kararBekleyen)} parça karar bekliyor` : null} /></div></Bolum>}
        {c.bakim === null || k.ust.makine === null ? null : <AcilirBolum baslik="Arıza ve bakım kayıtları" simge="wrench"><div className="tc-up-ayrinti"><BakimKayitlari makine={{ kod: k.ust.makine.kod, istasyon: k.ust.makine.istasyon }} /></div></AcilirBolum>}
      </div>
    </Pencere>
  );
}

// Makinelerinin günü. Kişinin girdiği nedenler burada yazılmaz; saatli liste makinenin penceresindedir.
function MakineleriBugun({ c, kutular, simdi, makineAc }: { c: CanliCevap; kutular: readonly (Kutucuk & { ust: { makine: { id: number } } })[]; simdi: number; makineAc: (k: Kutucuk) => void }) {
  const l = useMakineCizelgeleri(kutular.map((k) => k.ust.makine.id));
  const okunan = kutular.flatMap((k, i) => { const d = l[i]?.data; return d === undefined ? [] : [{ anahtar: k.ust.anahtar, kod: k.kod, c: d }]; });
  const hatali = l.find((q) => q.isError && q.data === undefined);
  return (
    <Bolum baslik={kutular.length === 1 ? `${kutular[0]!.kod} bugün` : 'Makineleri bugün'} not="Çizelge makineye aittir, kişiye değil">
      {okunan.length === 0 ? null : <Cizelge satirlar={okunan} isler={isleri(c)} suren={new Set(kutular.flatMap((k) => (k.is === null ? [] : [k.is.isEmriId])))} simdi={simdi} ac={(a) => { const k = kutular.find((x) => x.ust.anahtar === a); if (k !== undefined) makineAc(k); }} />}
      {hatali !== undefined ? <DurumKutusu durum="hata" mesaj="Çizelge okunamadı." yenile={() => { for (const q of l) if (q.isError) void q.refetch(); }} /> : okunan.length < kutular.length ? <DurumKutusu durum="yukleniyor" /> : null}
    </Bolum>
  );
}
export function KisiAyrintisi({ c, k, simdi, kapat, makineAc, ...gezinme }: Ortak & { k: KisiKutusu; makineAc: (k: Kutucuk) => void }) {
  const makineleri = [...new Map(k.isler.flatMap((x) => (x.kutu !== null && makineliMi(x.kutu) ? [[x.kutu.ust.anahtar, x.kutu] as const] : []))).values()];
  // İki makinede sürdürülen iş bir kez yazılır, makineleri yan yana.
  const isler = [...new Map(k.isler.map((x) => [x.is.isEmriId, x.is])).values()].map((is) => ({ is, l: k.isler.filter((x) => x.is.isEmriId === is.isEmriId) }));
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={k.kisi.ad}>
      <div className="tc-cn-ay" data-grup={k.grup} data-hal={k.durakli ? 'durakli' : undefined}>
        <div className="tc-cn-ay-bas"><span className="tc-cn-ay-kisi"><Damga ad={k.kisi.ad} buyuk /><span><b>{k.kisi.gorev ?? k.kisi.ad}</b><small>{k.band}{k.bandNotu === null ? '' : `, ${k.bandNotu}`}</small></span></span><Gezin {...gezinme} /></div>
        {isler.map(({ is, l }) => (
          <div key={is.isEmriId} className="tc-cn-ay-is" data-grup={l[0]!.grup} data-hal={l[0]!.kutu?.hal ?? (is.durum === 'durakli' ? 'durakli' : undefined)}>
            {l.map(({ kutu }) => (kutu === null ? <div key="yersiz" className="tc-cn-ay-yer"><b>{is.istasyon}</b><small>Makinesi belli değil</small></div>
              : <div key={kutu.ust.anahtar} className="tc-cn-ay-yer"><button type="button" onClick={() => makineAc(kutu)}><b>{kutu.kod}</b>{kutu.ust.makine === null ? null : <small>{kutu.istasyon}</small>}<Simge ad="chev-right" boyut="k" /></button><MakineBandi k={kutu} sade /></div>))}
            <IsBasi c={c} is={is} kutu={l[0]!.kutu} simdi={simdi} />
            <Adimlar is={is} />
          </div>
        ))}
        {makineleri.length === 0 ? null : <MakineleriBugun c={c} kutular={makineleri} simdi={simdi} makineAc={makineAc} />}
      </div>
    </Pencere>
  );
}
