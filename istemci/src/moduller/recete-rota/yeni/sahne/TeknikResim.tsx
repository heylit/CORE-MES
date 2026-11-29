import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { Dugme, DurumKutusu, Secim } from '../../../../ortak/arayuz/index.ts';
import { gorunusOku, resimAc, type AcikResim } from './resim-tuval.ts';
import type { Dikdortgen, Nokta } from './resim.ts';
import {
  bolgeAdi, bolgeSec, calismaOlcegi, cizilemeyenVarMi, YAKINLIKLAR, yayindakiTeknikResimler, type TeknikResim, type Yakinlik,
} from './teknik-resim.ts';
import type { PdfBelgesi } from './teknik-resim-pdf.ts';
import { studyoHataIletisi, teknikResimDosyasi, useTeknikResimler } from './veri.ts';

// Talimat stüdyosunun Teknik resim sekmesi (3846): ürünün yayındaki teknik resmi açılır, bir bölge sürüklenerek seçilir ve bölge Resim
// sekmesinde açılır; orada işaretlenip adıma kopya olarak eklenir. Teknik resim değişmez, Belge Merkezi'ne yazılmaz.

interface Acik { resim: TeknikResim; sayfaSayisi: number; sayfa: number; tuval: HTMLCanvasElement; pdf: PdfBelgesi | null }

interface Ozellikler {
  urunId: number;
  kapali: boolean;
  ac: (resim: AcikResim, ad: string) => void;
}

const YETKI_ILETISI = 'Teknik resimleri görme yetkiniz yok (Belge Merkezi okuma). Yöneticinizden isteyin.';

function calismaTuvali(r: AcikResim, zemin: string): HTMLCanvasElement {
  const o = Math.min(1, calismaOlcegi(r.en, r.boy));
  const t = document.createElement('canvas');
  t.width = Math.max(1, Math.round(r.en * o));
  t.height = Math.max(1, Math.round(r.boy * o));
  const c = t.getContext('2d');
  if (!c) throw new Error('Teknik resim çizilemedi.');
  c.fillStyle = zemin;
  c.fillRect(0, 0, t.width, t.height);
  c.drawImage(r.kaynak, 0, 0, t.width, t.height);
  return t;
}

function bolgeKes(kaynak: HTMLCanvasElement, k: Dikdortgen): AcikResim {
  const t = document.createElement('canvas');
  t.width = k.en;
  t.height = k.boy;
  const c = t.getContext('2d');
  if (!c) throw new Error('Bölge kesilemedi.');
  c.drawImage(kaynak, k.x, k.y, k.en, k.boy, 0, 0, k.en, k.boy);
  return { kaynak: t, en: k.en, boy: k.boy };
}

export function TeknikResimSekmesi({ urunId, kapali, ac }: Ozellikler) {
  const liste = useTeknikResimler(urunId, true);
  const [acik, acikYaz] = useState<Acik | null>(null);
  const [mesgul, mesgulYaz] = useState(false);
  const [ileti, iletiYaz] = useState<{ tamam: boolean; ileti: string } | null>(null);
  const [yakinlik, yakinlikYaz] = useState<Yakinlik>(1);
  const [kip, kipYaz] = useState<'sec' | 'kaydir'>('sec');
  const [surukle, surukleYaz] = useState<{ bas: Nokta; son: Nokta } | null>(null);
  const [bolge, bolgeYaz] = useState<Dikdortgen | null>(null);
  const gorunen = useRef<HTMLCanvasElement>(null);
  const ortu = useRef<HTMLCanvasElement>(null);
  const resimler = liste.data === undefined ? [] : yayindakiTeknikResimler(liste.data);

  // Açılan sayfa görünen tuvale bir kez kopyalanır; seçim çerçevesi ayrı örtü tuvalinde çizilir (sürüklerken sayfa yeniden çizilmez).
  useEffect(() => {
    const t = gorunen.current;
    if (t === null || acik === null) return;
    t.width = acik.tuval.width;
    t.height = acik.tuval.height;
    t.getContext('2d')?.drawImage(acik.tuval, 0, 0);
  }, [acik]);
  useEffect(() => {
    const t = ortu.current;
    if (t === null || acik === null) return;
    t.width = acik.tuval.width;
    t.height = acik.tuval.height;
    const c = t.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, t.width, t.height);
    const k = surukle === null ? bolge : bolgeKutusu(surukle);
    if (k === null) return;
    const g = gorunusOku(t);
    c.fillStyle = g.perde;
    c.globalAlpha = 0.45;
    c.fillRect(0, 0, t.width, t.height);
    c.clearRect(k.x, k.y, k.en, k.boy);
    c.globalAlpha = 1;
    c.strokeStyle = g.isaret;
    c.lineWidth = Math.max(2, Math.round(Math.max(t.width, t.height) / 600));
    c.strokeRect(k.x, k.y, k.en, k.boy);
  });

  // Yayında tek teknik resim varsa sekme onu kendiliğinden açar (bir kez; kullanıcı başka belge açınca karışmaz).
  const kendiliginden = useRef(false);
  useEffect(() => {
    const tek = resimler.length === 1 ? resimler[0] : undefined;
    if (tek === undefined || kendiliginden.current || acik !== null) return;
    kendiliginden.current = true;
    resmiAc(tek);
  });

  const bolgeKutusu = (s: { bas: Nokta; son: Nokta }): Dikdortgen | null => {
    if (acik === null) return null;
    const r = bolgeSec(s.bas, s.son, { en: acik.tuval.width, boy: acik.tuval.height });
    return 'hata' in r ? null : r;
  };

  const sayfaCiz = async (pdf: PdfBelgesi, sayfa: number): Promise<HTMLCanvasElement> => {
    const { pdfSayfasi } = await import('./teknik-resim-pdf.ts');
    return pdfSayfasi(pdf, sayfa, gorunusOku(gorunen.current ?? document.body).zemin);
  };
  const resmiAc = (r: TeknikResim) => {
    mesgulYaz(true); iletiYaz(null); bolgeYaz(null); surukleYaz(null);
    (async () => {
      const veri = await teknikResimDosyasi(r.belgeId, r.revizyonId);
      if (r.bicim === 'pdf') {
        const { pdfAc } = await import('./teknik-resim-pdf.ts');
        const pdf = await pdfAc(veri);
        const tuval = await sayfaCiz(pdf, 1);
        acikYaz({ resim: r, sayfaSayisi: pdf.numPages, sayfa: 1, tuval, pdf });
      } else {
        const resim = await resimAc(new Blob([veri.slice()]));
        acikYaz({ resim: r, sayfaSayisi: 1, sayfa: 1, tuval: calismaTuvali(resim, gorunusOku(gorunen.current ?? document.body).zemin), pdf: null });
      }
      yakinlikYaz(1);
    })().catch((h: unknown) => {
      iletiYaz({ tamam: false, ileti: h instanceof ApiHatasi && h.durum === 403 ? YETKI_ILETISI : studyoHataIletisi(h, 'Teknik resim açılamadı.') });
    }).finally(() => { mesgulYaz(false); });
  };
  const sayfaSec = (sayfa: number) => {
    if (acik?.pdf == null || sayfa === acik.sayfa) return;
    const { pdf } = acik;
    mesgulYaz(true); iletiYaz(null); bolgeYaz(null);
    sayfaCiz(pdf, sayfa).then((tuval) => { acikYaz({ ...acik, sayfa, tuval }); })
      .catch((h: unknown) => { iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Sayfa çizilemedi.') }); })
      .finally(() => { mesgulYaz(false); });
  };

  const nokta = (e: PointerEvent<HTMLCanvasElement>): Nokta | null => {
    if (acik === null) return null;
    const k = e.currentTarget.getBoundingClientRect();
    if (k.width <= 0 || k.height <= 0) return null;
    const p = { x: ((e.clientX - k.left) / k.width) * acik.tuval.width, y: ((e.clientY - k.top) / k.height) * acik.tuval.height };
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  };
  const bas = (e: PointerEvent<HTMLCanvasElement>) => {
    if (kip !== 'sec' || kapali || mesgul) return;
    const p = nokta(e);
    if (p === null) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    surukleYaz({ bas: p, son: p });
  };
  const tasi = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = surukle === null ? null : nokta(e);
    if (p !== null && surukle !== null) surukleYaz({ bas: surukle.bas, son: p });
  };
  const birak = () => {
    if (surukle === null || acik === null) return;
    surukleYaz(null);
    const r = bolgeSec(surukle.bas, surukle.son, { en: acik.tuval.width, boy: acik.tuval.height });
    if ('hata' in r) { iletiYaz({ tamam: false, ileti: r.hata }); return; }
    bolgeYaz(r);
    iletiYaz({ tamam: true, ileti: 'Bölge seçildi. Resim sekmesinde açıp işaretleyin.' });
  };

  const resimdeAc = (tumu: boolean) => {
    if (acik === null) return;
    const k: Dikdortgen | null = tumu ? { x: 0, y: 0, en: acik.tuval.width, boy: acik.tuval.height } : bolge;
    if (k === null) return;
    try {
      ac(bolgeKes(acik.tuval, k), bolgeAdi(acik.resim, acik.pdf === null ? null : acik.sayfa));
    } catch (h: unknown) {
      iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Bölge açılamadı.') });
    }
  };

  if (liste.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Teknik resimler okunuyor" />;
  if (liste.isError) {
    const yetkisiz = liste.error instanceof ApiHatasi && liste.error.durum === 403;
    return <DurumKutusu durum="hata" mesaj={yetkisiz ? YETKI_ILETISI : studyoHataIletisi(liste.error, 'Teknik resimler okunamadı.')} yenile={yetkisiz ? undefined : () => { void liste.refetch(); }} />;
  }

  return (
    <div className="tc-rs tc-tr" aria-busy={mesgul}>
      {resimler.length === 0 ? (
        <p className="tc-sh-not">
          {liste.data !== undefined && cizilemeyenVarMi(liste.data)
            ? 'Bu ürünün yayındaki teknik resmi burada açılamayan biçimde (ör. DXF). PDF ya da resim (PNG, JPEG) olarak yüklenince bölge seçilir.'
            : 'Bu ürünün Belge Merkezi\'nde yayında teknik resmi yok. Malzeme kartından teknik resim yükleyin.'}
        </p>
      ) : (
        <div className="tc-rs-kaynaklar" role="group" aria-label="Teknik resim">
          {resimler.map((r) => (
            <Dugme key={r.revizyonId} simge="file" aria-pressed={acik?.resim.revizyonId === r.revizyonId} disabled={mesgul} onClick={() => { resmiAc(r); }}>
              {`${r.ad} · rev ${r.rev}`}
            </Dugme>
          ))}
        </div>
      )}

      {acik !== null && (
        <>
          <div className="tc-rs-araclar" role="toolbar" aria-label="Teknik resim görünümü">
            {acik.sayfaSayisi > 1 && (
              <span className="tc-tr-sayfa-sec">
              <Secim etiket="Sayfa" value={String(acik.sayfa)} disabled={mesgul} onChange={(e) => { sayfaSec(Number(e.target.value)); }}
                secenekler={Array.from({ length: acik.sayfaSayisi }, (_, i) => ({ deger: String(i + 1), baslik: `${String(i + 1)} / ${String(acik.sayfaSayisi)}` }))} />
              </span>
            )}
            {YAKINLIKLAR.map((y) => (
              <Dugme key={y} aria-pressed={yakinlik === y} onClick={() => { yakinlikYaz(y); }}>{`%${String(y * 100)}`}</Dugme>
            ))}
            <Dugme simge="fit" aria-pressed={kip === 'sec'} disabled={kapali} onClick={() => { kipYaz('sec'); }}>Bölge seç</Dugme>
            <Dugme simge="expand" aria-pressed={kip === 'kaydir'} onClick={() => { kipYaz('kaydir'); }}>Kaydır</Dugme>
          </div>
          <div className="tc-tr-cerceve">
            <div className={`tc-tr-sayfa tc-tr-y${String(yakinlik)}${kip === 'sec' && !kapali ? ' tc-tr-secim' : ''}`}>
              <canvas ref={gorunen} aria-hidden="true" />
              <canvas ref={ortu} className="tc-tr-ortu" tabIndex={-1}
                aria-label={`Teknik resim: ${acik.resim.ad}, rev ${acik.resim.rev}${acik.pdf === null ? '' : `, sayfa ${String(acik.sayfa)}`}. ${bolge === null ? 'Bölge seçilmedi.' : 'Bölge seçildi.'}`}
                onPointerDown={bas} onPointerMove={tasi} onPointerUp={birak} onPointerCancel={() => { surukleYaz(null); }} />
            </div>
          </div>
        </>
      )}

      <p className={ileti?.tamam === false ? 'tc-sh-hata' : 'tc-sh-not'} role="status">{ileti?.ileti ?? ''}</p>
      <p className="tc-sh-not">Yalnız yayındaki revizyon açılır. Teknik resim değişmez; seçilen bölge Resim sekmesinde işaretlenip adıma kopya olarak eklenir.</p>
      <div className="tc-sh-araclar tc-rs-alt">
        <Dugme disabled={acik === null || mesgul || kapali} onClick={() => { resimdeAc(true); }}>Sayfanın tamamını aç</Dugme>
        <Dugme tur="birincil" simge="camera" disabled={bolge === null || mesgul || kapali} title={bolge === null ? 'Önce resmin üzerinde bir bölge sürükleyin.' : undefined}
          onClick={() => { resimdeAc(false); }}>Bölgeyi Resim sekmesinde aç</Dugme>
      </div>
    </div>
  );
}
