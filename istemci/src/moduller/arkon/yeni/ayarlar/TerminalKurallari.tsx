import { useState } from 'react';
import type {
  AlismaGecisiSatiri, TerminalEtkisi, TerminalKuraliAyari, TerminalKuraliSatiri, TerminalKurallariCevabi, TerminalMaddeSatiri, TerminalOnAyari,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  ALISMA_ON_AYARI, ETKI_SIKILIGI, GECIS_KURALI_ADI, TERMINAL_ETKI_ADI, TERMINAL_ETKI_KURULUMU, TERMINAL_URETIM_SIRASINDA, type TerminalEtkiAyari,
} from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import { AcKapa, Dugme, DurumKutusu, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { gunAySaat } from '../cekirdek/bicim.ts';
import {
  KARTSIZ_BASLATMA_AYARI, OTOMATIK_ISTEK_AYARI, useAlismaGecisleri, useMaddeEtkisiYaz, useOnAyar, useTerminalKurallari, useTerminalKuraliYaz,
} from '../../../uretim-emirleri/disari.ts';
import { KILITLI_TERMINAL_KURALLARI, KILITLI_URETIM_SIRASINDA, type KilitliKural } from './kurallar-terminal.ts';
import './terminal-kurallari.css';

// 4213, 4273 (karar 07.12 madde 1-3): Üretim Terminali kuralları. Her satırın etkisi Uyarır, Gerekçeyle geç ya da Durdurur; satırlar
// terminalde sorulduğu ana göre iki bölümdedir. Etkiyi ve ön ayarı yalnız yönetici değiştirir (sunucu da denetler); ötekiler yalnız görür.
export function TerminalKurallari() {
  const sorgu = useTerminalKurallari();
  const yaz = useTerminalKuraliYaz();
  const maddeYaz = useMaddeEtkisiYaz();
  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Kurallar okunuyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" mesaj="Terminal kuralları okunamadı" />;
  const c = sorgu.data;
  const { yazabilir } = c;
  const kilitli = !yazabilir || yaz.isPending || maddeYaz.isPending;
  const ayar = (a: TerminalKuraliAyari) => c.ayarlar.find((x) => x.ayar.anahtar === a);
  const ayarSatiri = (a: TerminalEtkiAyari) => {
    const s = ayar(a);
    return s ? <AyarEtkiSatiri key={a} satir={s} kurulum={TERMINAL_ETKI_KURULUMU[a]} alisma={ALISMA_ON_AYARI.includes(a)} kilitli={kilitli}
      degistir={(e) => { yaz.mutate({ satir: s, deger: e }); }} /> : null;
  };
  const etkiAyarlari = Object.keys(TERMINAL_ETKI_KURULUMU) as TerminalEtkiAyari[];
  const baslatAyarlari = etkiAyarlari.filter((a) => !TERMINAL_URETIM_SIRASINDA.includes(a));
  const kilitliMaddeler = c.maddeler.filter((m) => m.kilitli);
  const maddeler = c.maddeler.filter((m) => !m.kilitli && m.acik);
  const kapali = c.maddeler.filter((m) => !m.kilitli && !m.acik).length;
  const basit = ([KARTSIZ_BASLATMA_AYARI, OTOMATIK_ISTEK_AYARI] as const).flatMap((a) => { const s = ayar(a); return s ? [s] : []; });
  return (
    <div className="tc-ay6-liste">
      {yazabilir ? null : <p className="tc-ay6-kilit"><Simge ad="lock" boyut="k" />Salt okunur: kuralları yalnız yönetici değiştirir.</p>}
      {basit.map((s) => <KuralSatiri key={s.ayar.anahtar} satir={s} kilitli={kilitli} yetkisiz={!yazabilir} degistir={(d) => { yaz.mutate({ satir: s, deger: d }); }} />)}
      <OnAyarlar c={c} />
      <Bolum baslik="Başlatırken" alt="Uyarır: iş başlar, uyarı görünür ve kayda yazılır. Gerekçeyle geç: gerekçe istenir."
        sayi={`${String(kilitliMaddeler.length + maddeler.length + baslatAyarlari.length)} kural`} />
      {kilitliMaddeler.map((m) => <KilitliSatir key={m.kod} ad={m.ad} aciklama={MADDE_ACIKLAMASI[m.kod]} neden={KILITLI_MADDE_NEDENI[m.kod] ?? 'Kayıt bozulur.'} />)}
      {maddeler.map((m) => <MaddeSatiri key={m.kod} madde={m} kilitli={kilitli} degistir={(e) => { maddeYaz.mutate({ madde: m, etki: e }); }} />)}
      {kapali > 0 ? <p className="tc-tk-bos">Kapalı hazırlık maddesi {String(kapali)}: terminalde sorulmaz; Hazırlık maddeleri ekranında açılır.</p> : null}
      {baslatAyarlari.map(ayarSatiri)}
      <Bolum baslik="Üretim sırasında" alt="Sayım ve bitirmede terminalin sorduğu engeller."
        sayi={`${String(TERMINAL_URETIM_SIRASINDA.length)} kural + ${String(KILITLI_URETIM_SIRASINDA.length)} kilitli`} />
      {TERMINAL_URETIM_SIRASINDA.map(ayarSatiri)}
      {KILITLI_URETIM_SIRASINDA.map(([ad, neden]) => <KilitliSatir key={ad} ad={ad} neden={neden} />)}
      <KilitliGrup kurallar={KILITLI_TERMINAL_KURALLARI} />
      <GecilenKurallar />
    </div>
  );
}

const MADDE_ACIKLAMASI: Readonly<Record<string, string>> = {
  cizim: 'Çizim muaf tutulamaz (121 a).', yayin: 'Yayınlanmamış ya da geri çekilmiş paket.', cnc: 'Program makineye hazır (eski adı CNC kurulumu).',
  'talimat-okundu': '"Okudum, anladım" denmeden.',
};
const KILITLI_MADDE_NEDENI: Readonly<Record<string, string>> = { cizim: 'Yanlış revizyonla üretilir.', yayin: 'Terminal yanlış paketle çalışır.' };
const ETKI_SIRASI = (a: TerminalEtkisi, b: TerminalEtkisi) => ETKI_SIKILIGI[a] - ETKI_SIKILIGI[b];
const etkiMi = (d: unknown): d is TerminalEtkisi => d === 'durdur' || d === 'sor' || d === 'gec';
// Okunamayan değer Durdurur sayılır (sunucu da öyle uygular).
const etkiDegeri = (d: unknown): TerminalEtkisi => (etkiMi(d) ? d : 'durdur');

function Bolum({ baslik, alt, sayi }: { baslik: string; alt: string; sayi: string }) {
  return (
    <div className="tc-ay6-satir tc-tk-bolum" role="group" aria-label={baslik}>
      <div className="tc-ay6-metin"><h3>{baslik}</h3><small>{alt}</small></div>
      <span className="tc-rozet tc-rozet-pasif tc-rozet-cizgi">{sayi}</span>
    </div>
  );
}

function KilitliSatir({ ad, aciklama, neden }: { ad: string; aciklama?: string | undefined; neden: string }) {
  return (
    <div className="tc-ay6-satir">
      <div className="tc-ay6-metin"><b>{ad}</b>{aciklama ? <small>{aciklama}</small> : null}<small>Kilitli · {neden}</small></div>
      <span className="tc-tk-kilitli-rozet"><Simge ad="lock" boyut="k" />Durdurur</span>
    </div>
  );
}

function AyarEtkiSatiri({ satir, kurulum, alisma, kilitli, degistir }: {
  satir: TerminalKuraliSatiri; kurulum: TerminalEtkisi; alisma: boolean; kilitli: boolean; degistir: (e: TerminalEtkisi) => void;
}) {
  const { ayar } = satir;
  const secenekler = ayar.tur === 'secim' ? ayar.secenekler.map((o) => o.deger).filter(etkiMi) : [];
  const son = satir.zaman === null ? null : `Son değiştiren: ${satir.guncelleyen ?? 'bilinmiyor'} · ${gunAySaat(Date.parse(satir.zaman))}`;
  return <EtkiSatiri ad={baslikYap(ayar.baslik)} aciklama={ayar.aciklama} son={son} deger={etkiDegeri(ayar.deger)} kurulum={kurulum}
    alisma={alisma} secenekler={secenekler} kilitli={kilitli} degistir={degistir} />;
}

function MaddeSatiri({ madde, kilitli, degistir }: { madde: TerminalMaddeSatiri; kilitli: boolean; degistir: (e: TerminalEtkisi) => void }) {
  return <EtkiSatiri ad={madde.ad} aciklama={MADDE_ACIKLAMASI[madde.kod] ?? (madde.sistem ? null : 'Proje şablonundan özel madde.')} son={null}
    deger={madde.etki} kurulum={madde.kurulum} alisma={false} secenekler={['durdur', 'sor', 'gec']} kilitli={kilitli} degistir={degistir} />;
}

// 4273 madde 2: düğmeler gevşekten sıkıya (Uyarır, Gerekçeyle geç, Durdurur); darda seçim kutusu. Kurulumdan gevşek satır işaretlenir.
function EtkiSatiri({ ad, aciklama, son, deger, kurulum, alisma, secenekler, kilitli, degistir }: {
  ad: string; aciklama: string | null | undefined; son: string | null; deger: TerminalEtkisi; kurulum: TerminalEtkisi; alisma: boolean;
  secenekler: readonly TerminalEtkisi[]; kilitli: boolean; degistir: (e: TerminalEtkisi) => void;
}) {
  const sirali = [...secenekler].sort(ETKI_SIRASI);
  const gevsek = ETKI_SIKILIGI[deger] < ETKI_SIKILIGI[kurulum];
  const sec = (e: TerminalEtkisi) => { if (e !== deger) degistir(e); };
  return (
    <div className="tc-ay6-satir" data-gevsek={gevsek ? '' : undefined}>
      <div className="tc-ay6-metin">
        <b>{ad}</b>
        {aciklama ? <small>{aciklama}</small> : null}
        {gevsek ? <small className="tc-tk-gevsek">● Varsayılan: {TERMINAL_ETKI_ADI[kurulum]}{alisma && deger === 'gec' ? ' · alışma ön ayarından' : ''}</small> : null}
        {son ? <small>{son}</small> : null}
      </div>
      <div className="tc-tk-etki" role="group" aria-label={ad}>
        {sirali.map((e) => (
          <Dugme key={e} tur={deger === e ? 'birincil' : 'ikincil'} aria-pressed={deger === e} disabled={kilitli} onClick={() => { sec(e); }}>{TERMINAL_ETKI_ADI[e]}</Dugme>
        ))}
      </div>
      <select className="tc-tk-etki-secim" aria-label={ad} value={deger} disabled={kilitli} onChange={(e) => { sec(etkiDegeri(e.currentTarget.value)); }}>
        {sirali.map((e) => <option key={e} value={e}>{TERMINAL_ETKI_ADI[e]}</option>)}
      </select>
    </div>
  );
}

const baslikYap = (b: string) => { const kisa = b.replace(/^Üretim Terminali: /, ''); return (kisa[0] ?? '').toLocaleUpperCase('tr') + kisa.slice(1); };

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
  return [...ayarlar, ...maddeler];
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

function KilitliGrup({ kurallar }: { kurallar: readonly KilitliKural[] }) {
  return (
    <details className="tc-tk-kilitli">
      <summary><Simge ad="lock" boyut="k" />Değişmeyen öteki engeller ({String(kurallar.length)})</summary>
      <ul>{kurallar.map(([ad, neden]) => <li key={ad}><b>{ad}</b><small>{neden}</small></li>)}</ul>
    </details>
  );
}

const KIP_ADI: Readonly<Record<AlismaGecisiSatiri['kip'], string>> = { gec: 'Uyarır', sor: 'Gerekçeyle geç', alisma: 'Alışma kipi' };

// 4271 madde 3, 4273 madde 5: Uyarır ya da Gerekçeyle geç'le geçilen engeller kişi, iş, etki ve gerekçeyle listelenir.
function GecilenKurallar() {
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
