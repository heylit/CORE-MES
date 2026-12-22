import { useState } from 'react';
import type {
  AlismaGecisiSatiri, TerminalEtkisi, TerminalKuraliAyari, TerminalKuraliSatiri, TerminalKurallariCevabi, TerminalOnAyari,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  ALISMA_ON_AYARI, GECIS_KURALI_ADI, TERMINAL_ETKI_ADI, TERMINAL_ETKI_KURULUMU, type TerminalEtkiAyari,
} from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { GONDERME_KURULUM, GONDERME_MADDELERI, gondermeAyari } from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { OPERATOR_UYARILARI, operatorUyariAyari } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { AcKapa, Dugme, DurumKutusu, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { gunAySaat } from '../cekirdek/bicim.ts';
import {
  FAZLA_SAYIM_STOGU_AYARI, KARTSIZ_BASLATMA_AYARI, ONCEKI_HATALI_AYARI, ONCEKI_TESLIM_AYARI, OTOMATIK_ISTEK_AYARI, useAlismaGecisleri, useMaddeEtkisiYaz, useOnAyar, useTerminalKurallari, useTerminalKuraliYaz,
} from '../../../uretim-emirleri/disari.ts';
import {
  ASAMALAR, GONDERME_SATIR_ADI, type Hucre, type Kural, type KuralGrubu, baslikYap, etkiDegeri, gevsekMi, kuralMatrisi,
} from './uretim-kurallari.ts';
import './terminal-kurallari.css';
import './uretim-kurallari.css';

const etkiMi = (d: unknown): d is TerminalEtkisi => d === 'durdur' || d === 'sor' || d === 'gec';

// 4471 (kullanıcı 14.12): Üretim kuralları tek kart. Satır kural, sütun aşama (Gönderirken, Başlatırken, Üretim sırasında, Elle girişte);
// hücrede o aşamanın etkisi. Kuralları yalnız yönetici değiştirir (sunucu da denetler); ötekiler salt okunur görür. 360'ta satır açılır,
// aşamalar alt alta. Kurulumdan gevşek hücre kesikli çerçeve ve kurulum notuyla işaretlenir.
export function UretimKurallari() {
  const sorgu = useTerminalKurallari();
  const yaz = useTerminalKuraliYaz();
  const maddeYaz = useMaddeEtkisiYaz();
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Kurallar okunuyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Üretim kuralları okunamadı" />;
  const c = sorgu.data;
  const { yazabilir } = c;
  const kilitli = !yazabilir || yaz.isPending || maddeYaz.isPending;
  const ayar = (a: TerminalKuraliAyari) => c.ayarlar.find((x) => x.ayar.anahtar === a);
  const basit = ([KARTSIZ_BASLATMA_AYARI, ONCEKI_HATALI_AYARI, ONCEKI_TESLIM_AYARI, OTOMATIK_ISTEK_AYARI, FAZLA_SAYIM_STOGU_AYARI] as const).flatMap((a) => { const s = ayar(a); return s ? [s] : []; });
  const kapali = c.maddeler.filter((m) => !m.kilitli && !m.acik).length;
  const degistir = (h: Hucre, d: string) => {
    if (h.tur === 'madde') { if (etkiMi(d)) maddeYaz.mutate({ madde: h.madde, etki: d }); return; }
    if (h.tur === 'etki' || h.tur === 'elle') yaz.mutate({ satir: h.satir, deger: d });
  };
  return (
    <div className="tc-ay6-liste tc-uk">
      {yazabilir ? null : <p className="tc-ay6-kilit"><Simge ad="lock" boyut="k" />Salt okunur: kuralları yalnız yönetici değiştirir.</p>}
      <div className="tc-ay6-satir">
        <div className="tc-ay6-metin">
          <small>Her kural her aşamada ayrı seçilir. Uyarır: iş durmaz, uyarı görünür ve geçiş kayda yazılır. Gerekçeyle geç: gerekçe istenir. Durdurur: iş yapılmaz. Elle girişte Durdur ya da Uyarıyla geç.</small>
        </div>
        <a className="tc-uk-bag" href="/adim-durumu?gorunum=sablon"><Simge ad="book" boyut="k" />Hangi operasyonda ne gerekli: Hazırlık şablonu</a>
      </div>
      {basit.map((s) => <KuralSatiri key={s.ayar.anahtar} satir={s} kilitli={kilitli} yetkisiz={!yazabilir} degistir={(d) => { yaz.mutate({ satir: s, deger: d }); }} />)}
      <OnAyarlar c={c} />
      <div className="tc-uk-kap"><Matris gruplar={kuralMatrisi(c)} kilitli={kilitli} yetkisiz={!yazabilir} degistir={degistir} /></div>
      {kapali > 0 ? <p className="tc-tk-bos">Kapalı hazırlık maddesi {String(kapali)}: terminalde sorulmaz; Hazırlık maddeleri ekranında açılır.</p> : null}
      <p className="tc-tk-bos">Girişi yapanın kendi istasyon kapsamı, makinede elle girişin kapalı olması ve Hazırlık&apos;ta elle &quot;eksik&quot; işareti her zaman durdurur. İstasyon ve rota girdisi eksik iş gönderilmez.</p>
      <OperatorUyarilari c={c} kilitli={kilitli} yetkisiz={!yazabilir} degistir={(s, d) => { yaz.mutate({ satir: s, deger: d }); }} />
      <GecilenKurallar />
    </div>
  );
}

// 4672 (karar 21.12 madde 3 a): bilgi uyarıları satır satır açılıp kapanır; kapalı uyarı terminal ve elle giriş cevabında görünmez.
function OperatorUyarilari({ c, kilitli, yetkisiz, degistir }: {
  c: TerminalKurallariCevabi; kilitli: boolean; yetkisiz: boolean; degistir: (s: TerminalKuraliSatiri, d: boolean | string) => void;
}) {
  const satirlar = OPERATOR_UYARILARI.flatMap((u) => { const s = c.ayarlar.find((x) => x.ayar.anahtar === operatorUyariAyari(u)); return s ? [s] : []; });
  if (satirlar.length === 0) return null;
  const acik = satirlar.filter((s) => s.ayar.deger === true).length;
  return (
    <section className="tc-uk-uyarilar" aria-label="Operatöre gösterilen uyarılar">
      <div className="tc-ay6-satir">
        <div className="tc-ay6-metin">
          <b>Operatöre gösterilen uyarılar <span>{String(acik)} / {String(satirlar.length)} açık</span></b>
          <small>Kapalı uyarı terminalde ve elle girişte görünmez; iş, stok ve istek aynı yürür. Kural satırının Uyarır&apos;ı ve Durdurur reddi her zaman görünür.</small>
        </div>
      </div>
      {satirlar.map((s) => <KuralSatiri key={s.ayar.anahtar} satir={s} kilitli={kilitli} yetkisiz={yetkisiz} degistir={(d) => { degistir(s, d); }} />)}
    </section>
  );
}

const ELLE_ADI: Readonly<Record<'durdur' | 'uyar', string>> = { durdur: 'Durdur', uyar: 'Uyarıyla geç' };
function hucreDegeri(h: Hucre): { deger: string; secenekler: readonly (readonly [string, string])[]; kurulum: string | null } {
  if (h.tur === 'etki') return { deger: h.deger, secenekler: h.secenekler.map((e) => [e, TERMINAL_ETKI_ADI[e]] as const), kurulum: TERMINAL_ETKI_ADI[h.kurulum] };
  if (h.tur === 'madde') return { deger: h.madde.etki, secenekler: (['gec', 'sor', 'durdur'] as const).map((e) => [e, TERMINAL_ETKI_ADI[e]] as const), kurulum: TERMINAL_ETKI_ADI[h.madde.kurulum] };
  if (h.tur === 'elle') return { deger: h.deger, secenekler: (['uyar', 'durdur'] as const).map((e) => [e, ELLE_ADI[e]] as const), kurulum: null };
  return { deger: 'durdur', secenekler: [], kurulum: null };
}

function HucreSecimi({ k, a, h, kilitli, yetkisiz, degistir }: {
  k: Kural; a: string; h: Hucre | undefined; kilitli: boolean; yetkisiz: boolean; degistir: (h: Hucre, d: string) => void;
}) {
  if (!h) return <span className="tc-uk-yok" aria-label="Bu aşamada yok">—</span>;
  if (h.tur === 'kilit') return <span className="tc-tk-kilitli-rozet" title={h.neden}><Simge ad="lock" boyut="k" />Durdurur</span>;
  const { deger, secenekler, kurulum } = hucreDegeri(h);
  const gevsek = gevsekMi(h);
  const ton = deger === 'durdur' ? 'hata' : deger === 'sor' ? 'uyari' : 'bilgi';
  const ad = secenekler.find(([d]) => d === deger)?.[1] ?? deger;
  const secim = yetkisiz ? <span className="tc-uk-salt" data-ton={ton}>{ad}</span> : (
    <select className="tc-uk-secim" aria-label={`${k.ad}: ${a}`} value={deger} data-ton={ton} data-gevsek={gevsek ? '' : undefined} disabled={kilitli}
      onChange={(e) => { if (e.currentTarget.value !== deger) degistir(h, e.currentTarget.value); }}>
      {secenekler.map(([d, l]) => <option key={d} value={d}>{l}</option>)}
    </select>
  );
  return gevsek && kurulum ? <span className="tc-uk-hucre">{secim}<small className="tc-uk-gevsek"><Simge ad="alert" boyut="k" />Kurulum: {kurulum}</small></span> : secim;
}

function Matris({ gruplar, kilitli, yetkisiz, degistir }: { gruplar: readonly KuralGrubu[]; kilitli: boolean; yetkisiz: boolean; degistir: (h: Hucre, d: string) => void }) {
  return (
    <table className="tc-uk-tablo" aria-label="Üretim kuralları">
      <thead><tr><th scope="col">Kural</th>{ASAMALAR.map(([a, ad]) => <th key={a} scope="col">{ad}</th>)}</tr></thead>
      {gruplar.map(([grup, kurallar]) => (
        <tbody key={grup}>
          <tr className="tc-uk-grup"><th colSpan={5} scope="colgroup">{grup} <span>{String(kurallar.length)}</span></th></tr>
          {kurallar.map((k) => (
            <tr key={k.kod}>
              <th scope="row">
                <div className="tc-ay6-metin">
                  <b>{k.ad}</b>
                  {k.aciklama ? <small>{k.aciklama}</small> : null}
                  {Object.values(k.hucre).flatMap((h) => (h?.tur === 'kilit' ? [h.neden] : [])).map((n) => <small key={n} className="tc-uk-sonuc">Yalnız Durdurur: {n}</small>)}
                </div>
              </th>
              {ASAMALAR.map(([a, ad]) => (
                <td key={a} data-asama={ad} data-bos={k.hucre[a] ? undefined : ''}>
                  <HucreSecimi k={k} a={ad} h={k.hucre[a]} kilitli={kilitli} yetkisiz={yetkisiz} degistir={degistir} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

interface Degisim { ad: string; once: TerminalEtkisi; sonra: TerminalEtkisi }
// Sunucunun onAyarUygula'sıyla aynı hedefler: alışma yedi satırı Uyarır yapar; kurulum her etki satırını ve maddeyi varsayılana döndürür.
export function onAyarDegisimleri(c: TerminalKurallariCevabi, on: TerminalOnAyari): Degisim[] {
  const ayarlar = (on === 'alisma' ? ALISMA_ON_AYARI : Object.keys(TERMINAL_ETKI_KURULUMU) as TerminalEtkiAyari[]).flatMap((a): Degisim[] => {
    const s = c.ayarlar.find((x) => x.ayar.anahtar === a);
    if (!s) return [];
    const once = etkiDegeri(s.ayar.deger);
    const sonra: TerminalEtkisi = on === 'alisma' ? 'gec' : TERMINAL_ETKI_KURULUMU[a];
    return once === sonra ? [] : [{ ad: baslikYap(s.ayar.baslik), once, sonra }];
  });
  const maddeler = on === 'alisma' ? [] : c.maddeler.flatMap((m) => (m.etki === m.kurulum ? [] : [{ ad: m.ad, once: m.etki, sonra: m.kurulum }]));
  // 4471: kurulum gönderme satırlarını da Uyarır'a döndürür (sunucu onAyarUygula ile aynı).
  const gonderme = on === 'alisma' ? [] : GONDERME_MADDELERI.flatMap((m): Degisim[] => {
    const once = etkiDegeri(c.ayarlar.find((x) => x.ayar.anahtar === gondermeAyari(m))?.ayar.deger ?? GONDERME_KURULUM);
    return once === GONDERME_KURULUM ? [] : [{ ad: GONDERME_SATIR_ADI[m], once, sonra: GONDERME_KURULUM }];
  });
  return [...ayarlar, ...gonderme, ...maddeler];
}

function OnAyarlar({ c }: { c: TerminalKurallariCevabi }) {
  const [acik, acikYaz] = useState<TerminalOnAyari | null>(null);
  const uygula = useOnAyar();
  const farkli = onAyarDegisimleri(c, 'kurulum').length;
  const liste = acik === null ? [] : onAyarDegisimleri(c, acik);
  const kapat = () => { acikYaz(null); };
  return (
    <div className="tc-ay6-satir">
      <div className="tc-ay6-metin">
        <b>Ön ayarlar</b>
        <small className={c.gevsek > 0 ? 'tc-tk-gevsek' : undefined}>
          {c.gevsek > 0 ? '● ' : ''}Varsayılandan farklı {String(farkli)} satır · son 7 günde {String(c.sonYediGunGecis)} geçiş
        </small>
        <small>Alışma bitince &quot;Kurulum varsayılanları&quot;na dönün. İki düğme de değişecek satırları gösterip onay ister.</small>
      </div>
      {c.yazabilir ? (
        <div className="tc-tk-kip">
          <Dugme tur="ikincil" onClick={() => { acikYaz('alisma'); }}>Alışma ön ayarı</Dugme>
          <Dugme tur="ikincil" onClick={() => { acikYaz('kurulum'); }}>Kurulum varsayılanları</Dugme>
        </div>
      ) : null}
      <Pencere acik={acik !== null} kapat={kapat} baslik={acik === 'alisma' ? 'Alışma ön ayarı uygulansın mı?' : 'Kurulum varsayılanlarına dönülsün mü?'} alt={<>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme disabled={liste.length === 0} yukleniyor={uygula.isPending}
          onClick={() => { if (acik !== null) uygula.mutate(acik, { onSuccess: kapat }); }}>Uygula</Dugme>
      </>}>
        {liste.length === 0 ? <p>Değişecek satır yok.</p> : (
          <>
            <p>{acik === 'alisma'
              ? `${String(liste.length)} satır Uyarır olur. Bu satırlarda iş durmaz; uyarı görünür ve her geçiş kayda yazılır.`
              : `${String(liste.length)} satır kurulum varsayılanına döner.`}</p>
            <ul className="tc-tk-degisim">
              {liste.map((d) => <li key={d.ad}><b>{d.ad}</b><span>{TERMINAL_ETKI_ADI[d.once]} → {TERMINAL_ETKI_ADI[d.sonra]}</span></li>)}
            </ul>
            <p className="tc-tk-bos">Her satır denetim kaydına yazılır (kim, ne zaman, önceki değer).</p>
          </>
        )}
      </Pencere>
    </div>
  );
}

const KIP_ADI: Readonly<Record<AlismaGecisiSatiri['kip'], string>> = { gec: 'Uyarır', sor: 'Gerekçeyle geç', alisma: 'Alışma kipi' };

// 4271 madde 3, 4273 madde 5: Uyarır ya da Gerekçeyle geç'le geçilen engeller kişi, iş, etki ve gerekçeyle listelenir.
export function GecilenKurallar() {
  const [sayfa, sayfaYaz] = useState<number | null>(null);
  const [acik, acikYaz] = useState(false);
  const q = useAlismaGecisleri(sayfa, acik);
  return (
    <details className="tc-tk-kilitli tc-tk-alisma" onToggle={(e) => { acikYaz(e.currentTarget.open); }}>
      <summary><Simge ad="list" boyut="k" />Geçilen kurallar (Uyarır ve Gerekçeyle geç)</summary>
      {!acik ? null : q.isPending ? <DurumKutusu durum="yukleniyor" mesaj="Geçişler okunuyor" />
        : q.isError ? <DurumKutusu durum="hata" mesaj="Geçişler okunamadı" />
        : q.data.satirlar.length === 0 ? <p className="tc-tk-bos">Geçilen kural yok.</p>
        : (
          <>
            <ul>
              {q.data.satirlar.map((r) => (
                <li key={r.id}>
                  <b>{r.hazirlikMaddesi ? `${GECIS_KURALI_ADI[r.kural]}: ${r.hazirlikMaddesi}` : GECIS_KURALI_ADI[r.kural]}</b>
                  <small>{[r.kisi ?? 'Kişi bilinmiyor', r.emirNo === null ? null : `${r.emirNo}${r.opNo === null ? '' : ` · Op ${String(r.opNo)}`}`, gunAySaat(Date.parse(r.zaman))].filter(Boolean).join(' · ')}</small>
                  <small>{KIP_ADI[r.kip]}{r.gerekce ? ` · "${r.gerekce}"` : r.ayrinti ? ` · ${r.ayrinti}` : ''}</small>
                </li>
              ))}
            </ul>
            <div className="tc-tk-sayfa">
              {sayfa === null ? null : <Dugme tur="ikincil" onClick={() => { sayfaYaz(null); }}>En yeniler</Dugme>}
              {q.data.onceki === null ? null : <Dugme tur="ikincil" onClick={() => { sayfaYaz(q.data.onceki); }}>Daha eski</Dugme>}
            </div>
          </>
        )}
    </details>
  );
}

function KuralSatiri({ satir, kilitli, yetkisiz, degistir }: {
  satir: TerminalKuraliSatiri; kilitli: boolean; yetkisiz: boolean; degistir: (d: boolean | string) => void;
}) {
  const { ayar } = satir;
  const son = satir.zaman === null ? null : `Son değiştiren: ${satir.guncelleyen ?? 'bilinmiyor'} · ${gunAySaat(Date.parse(satir.zaman))}`;
  const baslik = baslikYap(ayar.baslik);
  return (
    <div className="tc-ay6-satir">
      <div className="tc-ay6-metin">
        <b>{baslik}</b>
        <small>{ayar.aciklama}</small>
        {son && <small>{son}</small>}
        {yetkisiz && ayar.tur === 'secim' && <small>Şu an: {ayar.secenekler.find((o) => o.deger === ayar.deger)?.etiket ?? 'bilinmiyor'}</small>}
      </div>
      {ayar.tur === 'boolean' && <AcKapa etiket={baslik} acik={ayar.deger === true} degistir={(v) => { degistir(v); }} disabled={kilitli} />}
      {ayar.tur === 'secim' && (
        <div className="tc-tk-kip" role="group" aria-label={baslik}>
          {ayar.secenekler.map((o) => (
            <Dugme key={o.deger} tur={ayar.deger === o.deger ? 'birincil' : 'ikincil'} aria-pressed={ayar.deger === o.deger} disabled={kilitli}
              onClick={() => { if (ayar.deger !== o.deger) degistir(o.deger); }}>{o.etiket}</Dugme>
          ))}
        </div>
      )}
    </div>
  );
}
