import { useState } from 'react';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Kart } from '../../ortak/arayuz/index.ts';
import { FAZ_ADLARI, KARAR_METNI, SART_METNI } from './apqp-gorunum.ts';
import { ganttVerisi, haftaBaslari, konum, type GanttCubugu, type GanttFazi, type GanttGorevi, type GanttKapisi, type GanttVerisi } from './apqp-gantt.ts';
import { tarihMetni } from './gosterim.ts';

const kisa = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}`;
const yerlestir = (aralik: GanttCubugu, bas: string, bit?: string) => (el: HTMLElement | null) => {
  if (!el) return;
  const k = konum(aralik, bas, bit);
  el.style.setProperty('--sol', `${k.sol.toFixed(3)}%`);
  el.style.setProperty('--en', `${k.en.toFixed(3)}%`);
};
const doldur = (oran: number) => (el: HTMLElement | null) => { el?.style.setProperty('--oran', String(Math.min(1, Math.max(0, oran / 100)))); };

// Etiketli kapı yalnız kapı görevinin satırında (karar ve şart son günleri); faz başlığında yalnız elmas, yanında yüzde yazar.
// sartNoktasi: kapalı fazın başlığında şart günleri kaybolmasın diye yalnız noktalar (yazısız) çizilir.
function Kapi({ aralik, kapi, ad, etiketli = false, sartNoktasi = etiketli }: {
  aralik: GanttCubugu; kapi: GanttKapisi; ad: string; etiketli?: boolean; sartNoktasi?: boolean;
}) {
  const karar = kapi.karar === null ? 'Karar yok' : KARAR_METNI[kapi.karar];
  return (
    <>
      <span className="tc-apqp-g-kapi" data-karar={kapi.karar ?? 'yok'} ref={yerlestir(aralik, kapi.gun)} role="img" aria-label={`${ad}: ${karar}, ${tarihMetni(kapi.gun)}`} title={`${ad} · ${karar} · ${tarihMetni(kapi.gun)}`} />
      {etiketli && kapi.karar !== null && kapi.sartlar.length === 0 && (
        <span className="tc-apqp-g-not tc-prj-soluk" ref={yerlestir(aralik, kapi.gun)} aria-hidden>{`${karar} · ${kisa(kapi.gun)}`}</span>
      )}
      {sartNoktasi && kapi.sartlar.map((s, i) => (
        <span key={`${s.gun}-${String(i)}`} className="tc-apqp-g-sart" data-durum={s.durum} ref={yerlestir(aralik, s.gun)} role="img"
          aria-label={`Şart son günü ${tarihMetni(s.gun)}, ${SART_METNI[s.durum]}: ${s.metin}`} title={`${s.metin} · son gün ${tarihMetni(s.gun)} · ${SART_METNI[s.durum]}`} />
      ))}
      {/* Yakın şart günleri üst üste binmesin: tek not son şartın sağında, bütün günleri sırayla yazar. */}
      {etiketli && kapi.sartlar.length > 0 && (
        <span className="tc-apqp-g-not tc-prj-soluk" ref={yerlestir(aralik, kapi.sartlar.map((s) => s.gun).sort().at(-1) ?? kapi.gun)} aria-hidden>
          {`Şart ${[...new Set(kapi.sartlar.map((s) => s.gun))].sort().map(kisa).join(' · ')}`}
        </span>
      )}
    </>
  );
}

function Zemin({ aralik, haftalar, bugun }: { aralik: GanttCubugu; haftalar: string[]; bugun: string }) {
  return (
    <>
      {haftalar.map((h) => <span key={h} className="tc-apqp-g-izgara" ref={yerlestir(aralik, h)} aria-hidden />)}
      <span className="tc-apqp-g-bugun" ref={yerlestir(aralik, bugun)} aria-hidden />
    </>
  );
}

function GorevSatiri({ g, aralik, haftalar, bugun }: { g: GanttGorevi; aralik: GanttCubugu; haftalar: string[]; bugun: string }) {
  const durum = g.bitti ? 'Bitti' : g.gecikmeGun !== null ? `${String(g.gecikmeGun)} gün gecikti` : `%${String(g.ilerleme)}`;
  return (
    <div className="tc-apqp-g-satir" role="row">
      <div className="tc-apqp-g-ad" role="rowheader" title={g.sorumlu === null ? g.ad : `${g.ad} · ${g.sorumlu}`}><span>{g.ad}</span></div>
      <div className="tc-apqp-g-zaman" role="cell">
        <Zemin aralik={aralik} haftalar={haftalar} bugun={bugun} />
        {g.kapi !== null
          ? <Kapi aralik={aralik} kapi={g.kapi} ad={g.ad} etiketli />
          : (
            <span className="tc-apqp-g-cubuk" data-durum={g.bitti ? 'bitti' : g.gecikmeGun !== null ? 'gec' : 'surer'} ref={yerlestir(aralik, g.cubuk.bas, g.cubuk.bit)}
              role="img" aria-label={`${g.ad}: ${tarihMetni(g.cubuk.bas)} – ${tarihMetni(g.cubuk.bit)}, ${durum}`} title={`${tarihMetni(g.cubuk.bas)} – ${tarihMetni(g.cubuk.bit)} · ${durum}`}>
              <i ref={doldur(g.ilerleme)} />
            </span>
          )}
        {g.gecikmeGun !== null && g.kapi === null && (
          <span className="tc-apqp-g-not tc-prj-gec" ref={yerlestir(aralik, g.cubuk.bit)}>{`+${String(g.gecikmeGun)} g gecikti`}</span>
        )}
      </div>
    </div>
  );
}

function FazBasligi({ f, acik, ac, aralik, haftalar, bugun }: {
  f: GanttFazi; acik: boolean; ac: () => void; aralik: GanttCubugu; haftalar: string[]; bugun: string;
}) {
  const kapiSatiriYok = !f.gorevler.some((g) => g.kapi !== null);
  return (
    <div className="tc-apqp-g-satir tc-apqp-g-faz" role="row">
      <div className="tc-apqp-g-ad" role="rowheader">
        <button type="button" className="tc-apqp-g-ac" aria-expanded={acik} onClick={ac}>
          <span aria-hidden>{acik ? '▾' : '▸'}</span><span>{f.ad}</span>
        </button>
      </div>
      <div className="tc-apqp-g-zaman" role="cell">
        <Zemin aralik={aralik} haftalar={haftalar} bugun={bugun} />
        {f.cubuk !== null && <span className="tc-apqp-g-ozet" ref={yerlestir(aralik, f.cubuk.bas, f.cubuk.bit)} aria-hidden />}
        {/* 4025 B1: fazda kapı görevi satırı yoksa (görevsiz ya da hepsi iptal) kapı ve şartlar başlıkta etiketiyle çizilir. */}
        {f.kapi !== null && (
          <Kapi aralik={aralik} kapi={f.kapi} ad={`Kapı ${String(f.faz)}`} etiketli={kapiSatiriYok} sartNoktasi={!acik || kapiSatiriYok} />
        )}
        {f.ilerleme !== null && f.cubuk !== null && (
          <span className="tc-apqp-g-not tc-prj-soluk" ref={yerlestir(aralik, f.kapi !== null && f.kapi.gun > f.cubuk.bit ? f.kapi.gun : f.cubuk.bit)}>{`%${String(f.ilerleme)}`}</span>
        )}
      </div>
    </div>
  );
}

// 4025 B3: çizelge boşsa neden söylenir; kullanıcı tarih girdiğini düşünüp boş ekran görmesin.
function bosIleti(v: GanttVerisi): string {
  const tarihYok = 'Kapı kararı ve şart tarihleri de yok.';
  if (v.gorevSayisi === 0) return `Bu projede görev yok. ${tarihYok}`;
  if (v.iptalSayisi === v.gorevSayisi) return `Bu projenin ${String(v.iptalSayisi)} görevi iptal. ${tarihYok}`;
  return 'Bu projede tarihli görev yok. Görevler dağıtılınca zaman çizelgesi burada görünür.';
}

// 3976 a: faz gruplu Gantt; telefonda bitmiş fazlar kapalı açılır. Salt okunur: tarih görev formundan değişir.
export function ApqpGantt({ apqp, yonetim, bugun }: { apqp: ApqpCevabi; yonetim: ProjeYonetimiCevabi; bugun: string }) {
  const v = ganttVerisi(apqp, yonetim.gorevler, yonetim.kilometreTaslari, bugun);
  const dar = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;
  const [kapali, kapaliYaz] = useState<ReadonlySet<string>>(() => new Set(dar ? v.fazlar.filter((f) => f.bitti).map((f) => f.ad) : []));
  const ac = (ad: string) => { kapaliYaz((k) => { const y = new Set(k); if (y.has(ad)) y.delete(ad); else y.add(ad); return y; }); };
  const aralik = v.aralik;
  const faz = FAZ_ADLARI[v.siradakiFaz - 1] ?? '';

  return (
    <Kart baslik="APQP zaman çizelgesi" simge="gantt">
      <dl className="tc-apqp-g-sayilar">
        <div><dt>Faz</dt><dd>{`${String(v.siradakiFaz)} / ${String(FAZ_ADLARI.length)} · ${faz}`}</dd></div>
        <div><dt>Plan bitiş</dt><dd><span>{tarihMetni(v.planBitis)}</span></dd></div>
        <div title="En büyük açık gecikme kadar kayar"><dt>Tahmini bitiş</dt>
          <dd className={v.enBuyukGecikme > 0 ? 'tc-prj-gec' : undefined}>{v.tahminiBitis === null ? '—' : <><span>{tarihMetni(v.tahminiBitis)}</span>{v.enBuyukGecikme > 0 && <> · <span>{`+${String(v.enBuyukGecikme)} g`}</span></>}</>}</dd></div>
        <div><dt>Geciken görev</dt><dd className={v.geciken > 0 ? 'tc-prj-gec' : undefined}>{String(v.geciken)}</dd></div>
      </dl>
      {aralik === null
        ? <p className="tc-prj-soluk">{bosIleti(v)}</p>
        : (
          <GanttGovdesi v={v.fazlar} aralik={aralik} bugun={bugun} kapali={kapali} ac={ac} ilkIsaret={v.gorevSayisi === v.iptalSayisi ? ilkIsaret(v.fazlar) : null} />
        )}
      {yonetim.gizliGorevVar && <p className="tc-prj-soluk">Görme yetkiniz olmayan görevler çizelgede yok.</p>}
      <ul className="tc-apqp-g-lejant" aria-label="Açıklama">
        <li><span className="tc-apqp-g-ornek" data-durum="bitti" />Bitti</li>
        <li><span className="tc-apqp-g-ornek" data-durum="surer" />Plan ve süren (dolu kısım ilerleme)</li>
        <li><span className="tc-apqp-g-ornek" data-durum="gec" />Gecikti</li>
        <li><span className="tc-apqp-g-ornek-kapi" />Kapı: yeşil geç, sarı şartlı, kırmızı dur, boş karar yok</li>
        <li><span className="tc-apqp-g-ornek-sart" />Şart son günü: turuncu açık, yeşil tamam, kırmızı gecikti</li>
        <li><span className="tc-apqp-g-ornek-bugun" />Bugün</li>
      </ul>
    </Kart>
  );
}

// 4025: görevsiz çizelgede yalnız kapı ve şart işaretleri var; telefonda ilk açılışta en erkeni (çoğu kez geciken şart) görünmeli.
function ilkIsaret(fazlar: GanttFazi[]): string | null {
  return fazlar.flatMap((f) => (f.kapi === null ? [] : [f.kapi.gun, ...f.kapi.sartlar.map((s) => s.gun)])).sort()[0] ?? null;
}

function GanttGovdesi({ v, aralik, bugun, kapali, ac, ilkIsaret: erken }: {
  v: GanttFazi[]; aralik: GanttCubugu; bugun: string; kapali: ReadonlySet<string>; ac: (ad: string) => void; ilkIsaret: string | null;
}) {
  const haftalar = haftaBaslari(aralik);
  const gunSayisi = Math.round((Date.parse(`${aralik.bit}T00:00:00Z`) - Date.parse(`${aralik.bas}T00:00:00Z`)) / 864e5) + 1;
  const kaydir = (el: HTMLDivElement | null) => {
    if (!el) return;
    el.style.setProperty('--gun', String(gunSayisi));
    const kayar = el.scrollWidth > el.clientWidth + 1;
    el.parentElement?.toggleAttribute('data-kayar', kayar);
    if (el.dataset.kaydi === undefined && kayar) {
      el.dataset.kaydi = '1';
      const k = konum(aralik, bugun);
      // Bugün görünen zaman alanının sol ucuna yakın açılır: gelecek sağda görünür kalır.
      const adEn = el.querySelector<HTMLElement>('.tc-apqp-g-ad')?.offsetWidth ?? 0;
      const bugunX = (k.sol / 100) * (el.scrollWidth - adEn);
      const gorunen = el.clientWidth - adEn;
      const rozetPayi = el.querySelector<HTMLElement>('.tc-apqp-g-bugun-et')?.offsetWidth ?? 0;
      let hedef = bugunX > gorunen * 0.6 ? Math.max(0, bugunX - Math.max(gorunen / 3, rozetPayi / 2 + 8)) : 0;
      if (erken !== null && erken < bugun) hedef = Math.min(hedef, Math.max(0, (konum(aralik, erken).sol / 100) * (el.scrollWidth - adEn) - 16));
      if (hedef > 0) el.scrollLeft = hedef;
    }
  };
  return (
    <div className="tc-apqp-g-kap">
    <div className="tc-apqp-g" ref={kaydir} role="table" aria-label="APQP zaman çizelgesi" tabIndex={0}>
      <div className="tc-apqp-g-satir tc-apqp-g-eksen" role="row">
        <div className="tc-apqp-g-ad tc-prj-soluk" role="columnheader">Faz / görev</div>
        <div className="tc-apqp-g-zaman" role="columnheader">
          {haftalar.map((h) => <span key={h} className="tc-apqp-g-hafta" ref={yerlestir(aralik, h)}>{kisa(h)}</span>)}
          <span className="tc-apqp-g-bugun-et" ref={yerlestir(aralik, bugun)}>{`Bugün ${kisa(bugun)}`}</span>
        </div>
      </div>
      {v.map((f) => {
        const acik = !kapali.has(f.ad);
        return (
          <div key={f.ad} role="rowgroup">
            <FazBasligi f={f} acik={acik} ac={() => { ac(f.ad); }} aralik={aralik} haftalar={haftalar} bugun={bugun} />
            {acik && f.gorevler.map((g) => <GorevSatiri key={g.id} g={g} aralik={aralik} haftalar={haftalar} bugun={bugun} />)}
            {acik && f.gorevler.length === 0 && (
              <div className="tc-apqp-g-satir" role="row"><div className="tc-apqp-g-ad tc-prj-soluk" role="cell">Bu fazda görev yok</div><div className="tc-apqp-g-zaman" role="cell" /></div>
            )}
          </div>
        );
      })}
    </div>
    <p className="tc-apqp-g-ipucu tc-prj-soluk">Çizelge yana kayar: ileri tarihler sağda.</p>
    </div>
  );
}
