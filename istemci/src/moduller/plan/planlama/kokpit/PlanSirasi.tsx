import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { Rozet, Simge, type RozetTonu } from '../../../../ortak/arayuz/index.ts';
import type { EmirYonu } from '../ayarlar/alanlar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { EtkiBolumu, useEtki } from './etki.tsx';
import { sureYaz, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import {
  YON_YAZISI, basaAl, elleSira, emirBaslangici, elleSirayiKaldir, emirTasi, kartTasi, planYonuYazisi, satirYonu, secimEmirleri, secimKartlari, secimOzeti,
  siraIpucu, siraKomutu, siraSatirlari, siraliKartlar, yonKomutlari, type SiraIstegi, type SiraSatiri,
} from './plan-sirasi.ts';
import type { TaslakYazici } from './taslak.ts';
import type { SiraKarti } from './yerlestirme.ts';
import './plan-sirasi.css';

const SIRA_ANAHTARI = 'coremes.kokpit-plan-sirasi';

// Plan sırası listesi (4211, karar 1 A, 2 a): Kokpit'in Emirler görünümünde sipariş ve emir satırları. Her satır ayrı seçilir (seçim çubuğu:
// Yerleştir, Baştan kur, Yön, Sırada başa al); her satırın yönü görünür; sıra tutamakla sürüklenir, klavyede ve telefonda ↑ ↓ ya da sıra no ile
// değişir. Sıra kesindir (termin ve öncelik kuralının önüne geçer); taslağa yazılır, etkisi Uygula'dan önce yazar, Geri al ile döner.
export interface PlanSirasiOzellikleri {
  c: PlanlamaCalismasi;
  m: Pick<KokpitModeli, 'isler'>;
  kartlar: readonly SiraKarti[];
  // Süzgeç ya da arama açıkken liste daralır; sıra yalnız bütün listede değişir.
  suzgecli: boolean;
  zaman: (t: number) => string;
  taslak: TaslakYazici | null;
  // Planı yazamayan kişide liste salt okunur: seçim ve sıra değişmez.
  yazabilir: boolean;
  mesgul: boolean;
  secim: ReadonlySet<string>;
  secimYaz: (s: ReadonlySet<string>) => void;
  // Seçili plansız emirleri verilen yönle yerleştirir; plan yoksa null.
  yerlestir: ((emirler: readonly string[], yon: 'ileri' | 'geri') => void) | null;
  // Baştan kur penceresini seçimle açar (kartlar: bütün kartı seçili olanlar, emirler: tek tek seçilenler); plan yoksa null.
  bastanKur: ((kartlar: readonly string[], emirler: readonly string[]) => void) | null;
  bildir: (ileti: string) => void;
}

const TON: Record<EmirDurumu, RozetTonu> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: 'tamam' };
const durumYazisi = (s: Pick<SiraSatiri, 'durum' | 'gecikme'>): string => (s.durum === 'gec' ? (s.gecikme !== null && s.gecikme > 0 ? `${sureYaz(s.gecikme)} geç` : 'Geç')
  : s.durum === 'risk' ? 'Riskli' : s.durum === 'plansiz' ? 'Plansız' : 'Zamanında');

type Tutulan = { anahtar: string; kart: string; emir: string | null };
type Birak = { anahtar: string; once: boolean };

export function PlanSirasi({ c, m, kartlar, suzgecli, zaman, taslak, yazabilir, mesgul, secim, secimYaz, yerlestir, bastanKur, bildir }: PlanSirasiOzellikleri) {
  const elle = useMemo(() => elleSira(c), [c]);
  const sk = useMemo(() => siraliKartlar(kartlar, m.isler, elle), [kartlar, m.isler, elle]);
  const satirlar = useMemo(() => siraSatirlari(sk, m.isler), [sk, m.isler]);
  const emirSayisi = useMemo(() => new Set(satirlar.flatMap((x) => x.emirler.map((e) => e.id))).size, [satirlar]);
  const P = useMemo(() => sk.filter((s) => s.planli), [sk]);
  const { durum, dene, uygula, vazgec } = useEtki({ c, taslak, sonuc: () => undefined });
  const [ipucu, setIpucu] = useState('');
  const [tutulan, setTutulan] = useState<Tutulan | null>(null);
  const [birak, setBirak] = useState<Birak | null>(null);
  const [menu, setMenu] = useState<'yerlestir' | 'yon' | null>(null);
  const [siraNo, setSiraNo] = useState<{ kart: string; deger: string } | null>(null);
  const yaziyor = useRef(false);
  // 4233 D2: liste varsayılan katlıdır (Gantt'a yer kalır); kişinin son seçimi saklanır. Seçim ya da etki sürerken açık kalır.
  const [acik0, setAcik0] = useState<boolean>(() => { try { return localStorage.getItem(SIRA_ANAHTARI) === 'acik'; } catch { return false; } });
  const acSec = (a: boolean): void => { setAcik0(a); try { localStorage.setItem(SIRA_ANAHTARI, a ? 'acik' : 'kapali'); } catch { /* saklanamazsa yalnız bu oturumda */ } };
  const etkide = durum.tur === 'hesap' || durum.tur === 'etki';
  const siraKapali = !yazabilir || taslak === null || mesgul || etkide || c.plan === null;
  const siraNedeni = c.plan === null ? 'Henüz plan yok; önce planı kurun.' : suzgecli ? 'Sırayı değiştirmek için süzgeci ve aramayı kaldırın.' : null;
  const tasinabilir = !siraKapali && !suzgecli;
  const acik = acik0 || secim.size > 0 || etkide;

  const uygulaSira = (x: SiraIstegi | null, yazi: string): void => {
    if (x === null || !tasinabilir) return;
    setIpucu(yazi);
    void dene(siraKomutu(x), x.isler);
  };
  const kartKonumu = (kart: string): number => P.findIndex((s) => s.k.kok === kart);
  const kartinPlanlilari = (kart: string): string[] => (P.find((s) => s.k.kok === kart)?.emirler ?? []).filter((e) => emirBaslangici(e, m.isler) !== null).map((e) => e.id);
  const emirKonumu = (kart: string, emir: string): number => kartinPlanlilari(kart).indexOf(emir);
  const kartaTasi = (kart: string, hedef: number): void => { uygulaSira(kartTasi(sk, m.isler, kart, hedef), siraIpucu(sk, kart, hedef)); };
  const emreTasi = (kart: string, emir: string, hedef: number): void => {
    const no = P.find((s) => s.k.kok === kart)?.emirler.find((e) => e.id === emir)?.no ?? emir;
    uygulaSira(emirTasi(sk, m.isler, emir, hedef), `${no} siparişinin içinde ${String(hedef + 1)}. sıraya geçer.`);
  };
  const kaydir = (s: SiraSatiri, adim: -1 | 1): void => {
    if (s.alt) { const i = emirKonumu(s.kart, s.emirler[0]!.id); if (i >= 0) emreTasi(s.kart, s.emirler[0]!.id, i + adim); return; }
    const i = kartKonumu(s.kart); if (i >= 0) kartaTasi(s.kart, i + adim);
  };
  const tusla = (ev: KeyboardEvent, s: SiraSatiri): void => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault(); kaydir(s, ev.key === 'ArrowUp' ? -1 : 1);
  };

  // Sürükle-bırak: kart satırı kartlar arasında, emir satırı yalnız kendi kartının emirleri arasında bırakılır.
  const uygunMu = (s: SiraSatiri): boolean => tutulan !== null && s.sira !== null && (tutulan.emir === null ? true : s.alt && s.kart === tutulan.kart);
  const ustunde = (ev: DragEvent, s: SiraSatiri): void => {
    if (!uygunMu(s)) return;
    ev.preventDefault();
    const r = ev.currentTarget.getBoundingClientRect();
    const once = ev.clientY < r.top + r.height / 2;
    if (birak?.anahtar !== s.anahtar || birak.once !== once) setBirak({ anahtar: s.anahtar, once });
  };
  const birakildi = (ev: DragEvent, s: SiraSatiri): void => {
    ev.preventDefault();
    const t = tutulan, b = birak;
    setTutulan(null); setBirak(null);
    if (t === null || b === null || !uygunMu(s)) return;
    if (t.emir === null) {
      const i = kartKonumu(t.kart), h = kartKonumu(s.kart);
      if (i < 0 || h < 0) return;
      let j = b.once ? h : h + 1; if (i < j) j -= 1;
      kartaTasi(t.kart, j);
    } else {
      const i = emirKonumu(t.kart, t.emir), h = emirKonumu(s.kart, s.emirler[0]!.id);
      if (i < 0 || h < 0) return;
      let j = b.once ? h : h + 1; if (i < j) j -= 1;
      emreTasi(t.kart, t.emir, j);
    }
  };
  const birakIpucu = ((): string | null => {
    if (tutulan === null || birak === null) return null;
    const hedefSatir = satirlar.find((x) => x.anahtar === birak.anahtar);
    if (!hedefSatir) return null;
    if (tutulan.emir !== null) return 'Bırakınca emir siparişinin içinde yer değiştirir; etkisi Uygula\'dan önce yazar.';
    const i = kartKonumu(tutulan.kart), h = kartKonumu(hedefSatir.kart);
    let j = birak.once ? h : h + 1; if (i < j) j -= 1;
    return `Bırakınca: ${siraIpucu(sk, tutulan.kart, j)} Etkisi Uygula'dan önce yazar.`;
  })();

  const secKapa = (a: string): void => { const y = new Set(secim); if (y.has(a)) y.delete(a); else y.add(a); secimYaz(y); };
  const seciliEmirler = secimEmirleri(satirlar, secim);
  const seciliPlansiz = seciliEmirler.filter((e) => e.durum === 'plansiz');
  const yonYaz = async (emirler: readonly { id: string; termin: number | null }[], yon: EmirYonu): Promise<void> => {
    if (taslak === null || yaziyor.current) return;
    const { komutlar, terminsiz } = yonKomutlari(c, emirler, yon);
    if (komutlar.length === 0) { bildir(terminsiz > 0 ? 'Termini olmayan emre Geri verilemez.' : 'Yön zaten bu.'); return; }
    yaziyor.current = true;
    let yazilan = 0;
    try {
      for (const [i, k] of komutlar.entries()) { if (!(await taslak.yaz(k, i === komutlar.length - 1))) break; yazilan++; }
    } finally { yaziyor.current = false; }
    if (yazilan > 0) bildir(`${String(yazilan)} emrin yönü ${YON_YAZISI[yon].toLocaleLowerCase('tr-TR')} oldu${terminsiz > 0 ? `; termini olmayan ${String(terminsiz)} emir ileri kaldı` : ''}. Geri al ile alınır.`);
  };
  const kartSecimi = [...secimKartlari(satirlar, secim)];
  const bastanKurIstegi = (): void => {
    if (!bastanKur) return;
    const tamKartlar = satirlar.filter((s) => !s.alt && secim.has(s.anahtar)).map((s) => s.kart);
    const tam = new Set(tamKartlar);
    bastanKur(tamKartlar, satirlar.filter((s) => s.alt && secim.has(s.anahtar) && !tam.has(s.kart)).map((s) => s.emirler[0]!.id));
  };

  if (satirlar.length === 0) return null;
  const planYon = planYonuYazisi(c);
  return (
    <section className="tc-pyq-ps" aria-label="Plan sırası">
      <header className="tc-pyq-ps-ust">
        <h3>
          <button type="button" className="tc-pyq-ps-ac" aria-expanded={acik} aria-controls={acik ? 'tc-pyq-ps-icerik' : undefined} disabled={acik && !acik0} onClick={() => { acSec(!acik0); }}>
            <Simge ad="chev-right" boyut="k" /><Simge ad="list" boyut="k" />Plan sırası<small>{`${String(emirSayisi)} emir${elle.length > 0 ? ` · ${String(elle.length)} elle` : ''}`}</small>
          </button>
        </h3>
        {acik && <small>{siraNedeni ?? (yazabilir ? 'Tutamakla sürükleyin ya da ↑ ↓. Elle sıra termin ve öncelikten önce gelir; taslağa girer, Geri al ile döner.' : 'Planı yalnız yazabilen kişi değiştirir.')}</small>}
        {acik && yazabilir && elle.length > 0 && (
          <button type="button" className="tc-pyq-kucuk" disabled={!tasinabilir} onClick={() => { uygulaSira(elleSirayiKaldir(sk, m.isler), 'Elle sıra kalkar; emirler kuralla dizilir.'); }}>Elle sırayı kaldır</button>
        )}
      </header>
      {acik && (<div className="tc-pyq-ps-icerik" id="tc-pyq-ps-icerik">
      {secim.size > 0 && yazabilir && (
        <div className="tc-pyq-ps-secim" role="toolbar" aria-label="Seçilenler">
          <b>{secimOzeti(satirlar, secim)}</b>
          <div className="tc-pyq-ps-secim-dugmeler">
          <span className="tc-pyq-ps-menu-yer">
            <button type="button" className="tc-pyq-kucuk" data-ps-yerlestir="" aria-expanded={menu === 'yerlestir'} disabled={!yerlestir || seciliPlansiz.length === 0 || mesgul}
              title={seciliPlansiz.length === 0 ? 'Seçimde planda yeri olmayan emir yok' : `${String(seciliPlansiz.length)} plansız emir yerleşir`} onClick={() => { setMenu(menu === 'yerlestir' ? null : 'yerlestir'); }}>
              <Simge ad="play" boyut="k" />Yerleştir<Simge ad="down" boyut="k" />
            </button>
            {menu === 'yerlestir' && yerlestir && (
              <span className="tc-pyq-ps-menu" role="menu" aria-label="Yerleştir">
                <button type="button" role="menuitem" onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'ileri'); }}>İleri<small>İlk boş saat</small></button>
                <button type="button" role="menuitem" disabled={seciliPlansiz.every((e) => e.termin === null)} onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'geri'); }}>
                  Geri<small>{seciliPlansiz.every((e) => e.termin === null) ? 'Termini yok' : 'Termine yetişecek en geç saat'}</small>
                </button>
              </span>
            )}
          </span>
          <button type="button" className="tc-pyq-kucuk" data-ps-bastan="" disabled={!bastanKur || mesgul} onClick={bastanKurIstegi}><Simge ad="rotate" boyut="k" />Baştan kur</button>
          <span className="tc-pyq-ps-menu-yer">
            <button type="button" className="tc-pyq-kucuk" data-ps-yon="" aria-expanded={menu === 'yon'} disabled={taslak === null || mesgul} onClick={() => { setMenu(menu === 'yon' ? null : 'yon'); }}>Yön<Simge ad="down" boyut="k" /></button>
            {menu === 'yon' && (
              <span className="tc-pyq-ps-menu" role="menu" aria-label="Seçilenlerin yönü">
                {(['plan', 'ileri', 'geri'] as const).map((y) => (
                  <button type="button" key={y} role="menuitem" disabled={y === 'geri' && seciliEmirler.every((e) => e.termin === null)} onClick={() => { setMenu(null); void yonYaz(seciliEmirler, y); }}>
                    {y === 'plan' ? `Plan gibi (${planYon})` : YON_YAZISI[y]}<small>{y === 'geri' ? 'Termine yetişecek en geç saat' : y === 'ileri' ? 'İlk boş saat' : 'Tüm planın yönü'}</small>
                  </button>
                ))}
              </span>
            )}
          </span>
          <button type="button" className="tc-pyq-kucuk" data-ps-basa="" disabled={!tasinabilir} title={siraNedeni ?? undefined}
            onClick={() => { uygulaSira(basaAl(sk, m.isler, new Set(kartSecimi)), `${String(kartSecimi.length)} sipariş sırada başa geçer.`); }}>Sırada başa al</button>
          <button type="button" className="tc-pyq-kucuk" onClick={() => { setMenu(null); secimYaz(new Set()); }}>Seçimi bırak</button>
          </div>
        </div>
      )}
      {(durum.tur === 'hesap' || durum.tur === 'etki' || durum.tur === 'hata') && (
        <div className="tc-pyq-ps-etki" role="status">
          <p><b>{ipucu}</b>{durum.tur === 'hesap' && <small>Etkisi hesaplanıyor</small>}</p>
          {durum.tur === 'hata' && <p className="tc-pyq-ayar-hata" role="alert">{durum.ileti}</p>}
          {durum.tur === 'etki' && <EtkiBolumu ad="Sıranın etkisi" e={durum.e} uygula={() => { void uygula(durum.e); }} vazgec={() => { void vazgec(); }} />}
        </div>
      )}
      {birakIpucu !== null && <p className="tc-pyq-ps-ipucu" role="status">{birakIpucu}</p>}
      <div className="tc-pyq-ps-liste" role="table" aria-label="Plan sırası">
        <div className="tc-pyq-ps-bas" role="row">
          {['', '', 'Sıra', 'Sipariş / emir', 'Termin', 'Plan bitiş', 'Yön', 'Durum', ''].map((x, i) => <span key={i} role="columnheader" className={x === 'Plan bitiş' ? 'tc-pyq-ps-gizle' : i === 8 ? 'tc-pyq-ps-oklar' : undefined}>{x}</span>)}
        </div>
        {satirlar.map((s) => {
          const kartSecili = s.alt && secim.has(`k:${s.kart}`);
          const secili = secim.has(s.anahtar) || kartSecili;
          const yon = satirYonu(c, s.emirler);
          const terminVar = s.emirler.some((e) => e.termin !== null);
          const surulur = tasinabilir && s.sira !== null;
          const konum = s.alt ? emirKonumu(s.kart, s.emirler[0]!.id) : kartKonumu(s.kart);
          const ilkMi = konum <= 0, sonMu = konum < 0 || konum >= (s.alt ? kartinPlanlilari(s.kart).length : P.length) - 1;
          return (
            <div
              key={s.anahtar} role="row" className="tc-pyq-ps-satir" data-ps-satir={s.anahtar} data-alt={s.alt ? '' : undefined} data-d={s.durum}
              data-secili={secili ? '' : undefined} data-tutulan={tutulan?.anahtar === s.anahtar ? '' : undefined}
              data-birak={birak?.anahtar === s.anahtar ? (birak.once ? 'once' : 'sonra') : undefined}
              onDragOver={(ev) => { ustunde(ev, s); }} onDrop={(ev) => { birakildi(ev, s); }}
            >
              <span role="cell" className="tc-pyq-ps-tut-hucre">
                {surulur && (
                  <button
                    type="button" className="tc-pyq-ps-tut" draggable aria-label={`${s.no} sırasını değiştir (yukarı ve aşağı ok)`} title="Sürükleyin ya da ↑ ↓"
                    onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', s.anahtar); setTutulan({ anahtar: s.anahtar, kart: s.kart, emir: s.alt ? s.emirler[0]!.id : null }); }}
                    onDragEnd={() => { setTutulan(null); setBirak(null); }}
                    onKeyDown={(ev) => { tusla(ev, s); }}
                  ><Simge ad="sort" boyut="k" /></button>
                )}
              </span>
              <span role="cell">
                {yazabilir && <label className="tc-pyq-ps-kutu-yer"><input type="checkbox" className="tc-pyq-ps-kutu" checked={secili} disabled={kartSecili} aria-label={`${s.no} seç`} onChange={() => { secKapa(s.anahtar); }} /></label>}
              </span>
              <span role="cell" className="tc-pyq-ps-no">
                {siraNo?.kart === s.kart && !s.alt ? (
                  <input
                    type="number" min={1} max={P.length} value={siraNo.deger} aria-label={`${s.no} sıra no`} autoFocus
                    onChange={(ev) => { setSiraNo({ kart: s.kart, deger: ev.target.value }); }}
                    onBlur={() => { setSiraNo(null); }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Escape') setSiraNo(null);
                      if (ev.key !== 'Enter') return;
                      const n = Number(siraNo.deger); setSiraNo(null);
                      if (Number.isInteger(n) && n >= 1) kartaTasi(s.kart, n - 1);
                    }}
                  />
                ) : s.sira === null ? <span title="Plansız emir sıraya girmez; önce yerleştirin">—</span>
                  : !s.alt && surulur ? <button type="button" className="tc-pyq-ps-no-dugme" title="Sıra no yazın" aria-label={`${s.no} sıra no ${s.sira}; değiştir`} onClick={() => { setSiraNo({ kart: s.kart, deger: s.sira ?? '' }); }}>{s.sira}</button>
                  : <span>{s.sira}</span>}
                {s.elle && s.sira !== null && !s.alt && <span className="tc-pyq-ps-elle" title="Elle sırada: termin ve öncelikten önce gelir"><Simge ad="pin" boyut="k" /></span>}
              </span>
              <span role="cell" className="tc-pyq-ps-ad"><b className="tc-pyq-mono">{s.no}</b><small>{s.aciklama}</small></span>
              <span role="cell" data-ad="Termin">{s.termin === null ? 'yok' : zaman(s.termin)}</span>
              <span role="cell" data-ad="Plan bitiş" className="tc-pyq-ps-gizle">{s.bitis === null ? '—' : zaman(s.bitis)}</span>
              <span role="cell" className="tc-pyq-ps-yon">
                <select
                  value={yon} aria-label={`${s.no} yönü`} disabled={!yazabilir || taslak === null || mesgul} data-ayri={yon !== 'plan' ? '' : undefined}
                  onChange={(ev) => { const y = ev.target.value; if (y === 'plan' || y === 'ileri' || y === 'geri') void yonYaz(s.emirler, y); }}
                >
                  {yon === 'karisik' && <option value="karisik" disabled>Karışık</option>}
                  <option value="plan">{`Plan gibi (${planYon})`}</option>
                  <option value="ileri">İleri</option>
                  <option value="geri" disabled={!terminVar}>{terminVar ? 'Geri' : 'Geri (termin yok)'}</option>
                </select>
              </span>
              <span role="cell"><Rozet ton={TON[s.durum]} gorunum="cizgi">{durumYazisi(s)}</Rozet></span>
              <span role="cell" className="tc-pyq-ps-oklar">
                {surulur && (
                  <>
                    <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra yukarı`} disabled={ilkMi} onClick={() => { kaydir(s, -1); }}><Simge ad="up" boyut="k" /></button>
                    <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra aşağı`} disabled={sonMu} onClick={() => { kaydir(s, 1); }}><Simge ad="down" boyut="k" /></button>
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>
      </div>)}
    </section>
  );
}
