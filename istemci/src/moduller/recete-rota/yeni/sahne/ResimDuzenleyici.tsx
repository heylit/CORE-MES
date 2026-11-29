import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Dugme, OnayPenceresi, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { AZAMI_ADIM_MEDYASI, medyaAdresi, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import {
  BOS_DURUM, degisti, icerikKutusu, dikdortgen, dondur, donukBoyut, enAzBoy, gorunenAlan, isaretEkle, ORANLAR, resimNoktasi, sonrakiNumara,
  type DuzenDurumu, type Isaret, type IsaretTuru, type Nokta, type Oran,
} from './resim.ts';
import { StudyoHatasi } from './kurallar.ts';
import { gorunusOku, resimAc, resmiCiz, tuvaldenDosya, type AcikResim } from './resim-tuval.ts';
import { studyoHataIletisi } from './veri.ts';

// Talimat resmi düzenleyicisi (3846 dilim 2, stüdyonun Resim sekmesi). Kaynak: dosya, telefon kamerası, 3B sahne, adımdaki resim ya da
// Teknik resim sekmesinde seçilen bölge (ilkKaynak; sekme açılınca bir kez alınır).
// Asıl dosya değişmez: düzenlenen kopya yeni resim olarak taslağın adımına eklenir, kayıt "Taslağı kaydet" iledir.

type Arac = 'kirp' | IsaretTuru;
const ARACLAR: readonly { arac: Arac; ad: string; simge: SimgeAdi }[] = [
  { arac: 'kirp', ad: 'Kırp', simge: 'fit' },
  { arac: 'ok', ad: 'Ok', simge: 'next' },
  { arac: 'daire', ad: 'Daire', simge: 'target' },
  { arac: 'kutu', ad: 'Kutu', simge: 'stop' },
  { arac: 'numara', ad: 'Numara', simge: 'tag' },
  { arac: 'yazi', ad: 'Yazı', simge: 'edit' },
  { arac: 'mozaik', ad: 'Gizle (mozaik)', simge: 'grid' },
];
const ORAN_ADLARI: Record<Oran, string> = { serbest: 'Serbest', '1:1': 'Kare', '4:3': '4:3', '16:9': '16:9' };
const GECMIS_SINIRI = 50;

interface Kaynak { resim: AcikResim; ad: string; ozet: string | null }

interface Ozellikler {
  adimlar: readonly AdimTaslagi[];
  adimNo: number;
  adimSec: (adimNo: number) => void;
  kapali: boolean;
  sahneResmi: (() => Promise<Blob>) | null;
  sahneNedeni: string | null;
  ekle: (blob: Blob, ad: string) => Promise<string>;
  asiliKaldir: (ozet: string) => void;
  ilkKaynak?: { resim: AcikResim; ad: string } | null;
  ilkKaynakAlindi?: () => void;
}

const adSade = (ad: string) => ad.replace(/\.[a-z0-9]+$/i, '').slice(0, 100);

export function ResimDuzenleyici({ adimlar, adimNo, adimSec, kapali, sahneResmi, sahneNedeni, ekle, asiliKaldir, ilkKaynak = null, ilkKaynakAlindi }: Ozellikler) {
  const [kaynak, kaynakYaz] = useState<Kaynak | null>(() => (ilkKaynak === null ? null : { ...ilkKaynak, ozet: null }));
  const [durum, durumYaz] = useState<DuzenDurumu>(BOS_DURUM);
  const [gecmis, gecmisYaz] = useState<DuzenDurumu[]>([]);
  const [arac, aracYaz] = useState<Arac>('ok');
  const [oran, oranYaz] = useState<Oran>('serbest');
  const [metin, metinYaz] = useState('');
  const [surukle, surukleYaz] = useState<{ bas: Nokta; son: Nokta } | null>(null);
  const [ileti, iletiYaz] = useState<{ tamam: boolean; ileti: string } | null>(null);
  const [mesgul, mesgulYaz] = useState<'yok' | 'acma' | 'ekleme'>('yok');
  const [donmeOnayi, donmeOnayiYaz] = useState(false);
  // Adımdaki resimden kopya eklenince asıl resim adımda kalır; gizleme için düzenlendiyse kaldırılması önerilir.
  const [asil, asilYaz] = useState<{ ozet: string; ad: string } | null>(null);
  const tuval = useRef<HTMLCanvasElement>(null);
  // Teknik resim bölgesi bir kez açılır; sekme yeniden açılınca aynı bölge yeniden gelmesin.
  useEffect(() => { if (ilkKaynak !== null) ilkKaynakAlindi?.(); }, []);
  const adim = adimlar[adimNo];
  const resimler = adim?.medya.filter((m) => m.tur === 'resim') ?? [];
  const medyaSayisi = adim?.medya.length ?? 0;

  const tam = kaynak === null ? null : donukBoyut(kaynak.resim.en, kaynak.resim.boy, durum.aci);
  // Kırparken resmin tamamı ve çerçeve görünür; öteki araçlarda kırpılmış bölge.
  const alan = kaynak === null ? null : arac === 'kirp' ? gorunenAlan({ ...durum, kirp: null }, { en: kaynak.resim.en, boy: kaynak.resim.boy }) : gorunenAlan(durum, { en: kaynak.resim.en, boy: kaynak.resim.boy });
  const taslak: Isaret | null = surukle === null || arac === 'kirp' || arac === 'numara' || arac === 'yazi' ? null : { tur: arac, bas: surukle.bas, son: surukle.son };
  const cerceve = arac !== 'kirp' || tam === null ? null : surukle !== null ? dikdortgen(surukle.bas, surukle.son, oran, tam) : durum.kirp;

  useEffect(() => {
    const t = tuval.current;
    if (t === null || kaynak === null || alan === null) return;
    resmiCiz(t, kaynak.resim, durum.aci, alan, taslak === null ? durum.isaretler : [...durum.isaretler, taslak], gorunusOku(t), cerceve);
  });

  const ac = (yukle: () => Promise<Blob>, ad: string, ozet: string | null = null) => {
    mesgulYaz('acma'); iletiYaz(null); asilYaz(null);
    (async () => {
      const resim = await resimAc(await yukle());
      kaynakYaz({ resim, ad, ozet });
      durumYaz(BOS_DURUM); gecmisYaz([]); surukleYaz(null);
    })().catch((h: unknown) => { iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Resim açılamadı.') }); }).finally(() => { mesgulYaz('yok'); });
  };
  const dosyaSecildi = (dosya: File | undefined) => {
    if (dosya === undefined) return;
    if (!dosya.type.startsWith('image/')) { iletiYaz({ tamam: false, ileti: 'Yalnız resim dosyası açılır (PNG, JPEG, WebP).' }); return; }
    ac(() => Promise.resolve(dosya), dosya.name);
  };
  const adimResmi = async (ozet: string): Promise<Blob> => {
    const c = await fetch(medyaAdresi(ozet), { credentials: 'same-origin' });
    if (!c.ok) throw new StudyoHatasi('Resim sunucudan okunamadı; yeni yüklendiyse önce Taslağı kaydet.');
    return c.blob();
  };

  const degistir = (yeni: DuzenDurumu) => { gecmisYaz((g) => [...g, durum].slice(-GECMIS_SINIRI)); durumYaz(yeni); iletiYaz(null); };
  const geriAl = () => {
    const once = gecmis[gecmis.length - 1];
    if (once === undefined) return;
    gecmisYaz(gecmis.slice(0, -1)); durumYaz(once);
  };
  const dondurIste = () => { if (durum.kirp !== null || durum.isaretler.length > 0) donmeOnayiYaz(true); else degistir(dondur(durum)); };

  const tekNokta = (yer: Nokta) => {
    if (tam === null) return;
    const i: Isaret = arac === 'numara' ? { tur: 'numara', yer, no: sonrakiNumara(durum.isaretler) } : { tur: 'yazi', yer, metin };
    const r = isaretEkle(durum, i, tam);
    if ('hata' in r) iletiYaz({ tamam: false, ileti: r.hata }); else degistir(r);
  };
  const nokta = (e: PointerEvent<HTMLCanvasElement>): Nokta | null => {
    if (alan === null) return null;
    const t = e.currentTarget;
    const k = t.getBoundingClientRect();
    const ic = icerikKutusu(k.width, k.height, t.width, t.height);
    return resimNoktasi({ x: e.clientX - k.left - ic.x, y: e.clientY - k.top - ic.y }, ic.en, ic.boy, alan);
  };
  const bas = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = nokta(e);
    if (p === null || kapali) return;
    if (arac === 'numara' || arac === 'yazi') { tekNokta(p); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    surukleYaz({ bas: p, son: p });
  };
  const tasi = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = surukle === null ? null : nokta(e);
    if (p !== null && surukle !== null) surukleYaz({ bas: surukle.bas, son: p });
  };
  const birak = () => {
    if (surukle === null || tam === null) return;
    surukleYaz(null);
    if (arac === 'kirp') {
      const k = dikdortgen(surukle.bas, surukle.son, oran, tam);
      const enAz = enAzBoy(tam.en, tam.boy);
      if (k.en < enAz || k.boy < enAz) { iletiYaz({ tamam: false, ileti: 'Kırpmak için resmin üzerinde bir alan sürükleyin.' }); return; }
      degistir({ ...durum, kirp: k });
      aracYaz('ok');
      return;
    }
    if (arac === 'numara' || arac === 'yazi') return;
    const r = isaretEkle(durum, { tur: arac, bas: surukle.bas, son: surukle.son }, tam);
    if ('hata' in r) iletiYaz({ tamam: false, ileti: r.hata }); else degistir(r);
  };
  // Klavyeyle numara ve yazı görünen alanın ortasına konur; çizim araçları fare ya da dokunma ister.
  const tus = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || alan === null || kapali || (arac !== 'numara' && arac !== 'yazi')) return;
    e.preventDefault();
    tekNokta({ x: alan.x + alan.en / 2, y: alan.y + alan.boy / 2 });
  };

  // Yetkisizde kaynak açılamaz; neden kaynak yokluğudur.
  const ekleNedeni = kaynak === null ? 'Önce bir resim açın.'
      : adim === undefined ? 'Adım bulunamadı.'
        : medyaSayisi >= AZAMI_ADIM_MEDYASI ? `Bu adımda ${String(AZAMI_ADIM_MEDYASI)} medya var; birini Metin ve kontrol sekmesinden kaldırın.`
          : kaynak.ozet !== null && !degisti(durum) ? 'Resim değişmedi; kırpın ya da işaretleyin.' : null;
  const kopyayiEkle = () => {
    const t = document.createElement('canvas');
    if (kaynak === null || ekleNedeni !== null) return;
    mesgulYaz('ekleme'); iletiYaz(null);
    (async () => {
      resmiCiz(t, kaynak.resim, durum.aci, gorunenAlan(durum, { en: kaynak.resim.en, boy: kaynak.resim.boy }), durum.isaretler, gorunusOku(tuval.current ?? t));
      const { blob, uzanti } = await tuvaldenDosya(t);
      const sonuc = await ekle(blob, `${adSade(kaynak.ad)}-duzenli.${uzanti}`);
      if (kaynak.ozet !== null) asilYaz({ ozet: kaynak.ozet, ad: kaynak.ad });
      kaynakYaz(null); durumYaz(BOS_DURUM); gecmisYaz([]);
      iletiYaz({ tamam: true, ileti: sonuc });
    })().catch((h: unknown) => { iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Kopya eklenemedi.') }); }).finally(() => { mesgulYaz('yok'); });
  };
  const vazgec = () => { kaynakYaz(null); durumYaz(BOS_DURUM); gecmisYaz([]); iletiYaz(null); };

  return (
    <div className="tc-rs" aria-busy={mesgul !== 'yok'}>
      <div className="tc-rs-ust">
        <label className="tc-sh-alan tc-rs-adim">
          <span>Adım</span>
          <select value={adimNo} onChange={(e) => { adimSec(Number(e.target.value)); }}>
            {adimlar.map((a, i) => <option key={i} value={i}>{`${String(i + 1)}. ${a.baslik.trim() === '' ? 'Başlıksız adım' : a.baslik}`}</option>)}
          </select>
        </label>
        <span className="tc-sh-not">{`Adımın medyası ${String(medyaSayisi)} / ${String(AZAMI_ADIM_MEDYASI)}`}</span>
      </div>

      <div className="tc-rs-kaynaklar" role="group" aria-label="Resim kaynağı">
        <label className="tc-rs-dosya">
          <Simge ad="upload" boyut="k" />Dosya yükle
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={kapali || mesgul !== 'yok'} onChange={(e) => { dosyaSecildi(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <label className="tc-rs-dosya">
          <Simge ad="camera" boyut="k" />Fotoğraf çek
          <input type="file" accept="image/*" capture="environment" disabled={kapali || mesgul !== 'yok'} onChange={(e) => { dosyaSecildi(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <Dugme simge="cube" className="tc-sh-duzen" disabled={kapali || sahneResmi === null || mesgul !== 'yok'} title={sahneNedeni ?? undefined}
          onClick={() => { if (sahneResmi) ac(sahneResmi, `adim${String(adimNo + 1)}-3b.png`); }}>3B sahneden al</Dugme>
        {resimler.map((m) => (
          <Dugme key={m.ozet} simge="file" disabled={kapali || mesgul !== 'yok'} onClick={() => { ac(() => adimResmi(m.ozet), m.ad, m.ozet); }}>{m.ad}</Dugme>
        ))}
      </div>
      {sahneResmi === null && sahneNedeni !== null && <p className="tc-sh-not tc-sh-duzen">{`3B sahneden al: ${sahneNedeni}`}</p>}

      {kaynak !== null && (
        <>
          <div className="tc-rs-araclar" role="toolbar" aria-label="Düzenleme araçları">
            {ARACLAR.map((a) => (
              <span key={a.arac} className="tc-rs-arac">
                <Dugme simge={a.simge} aria-pressed={arac === a.arac} disabled={kapali} onClick={() => { aracYaz(a.arac); }}>{a.ad}</Dugme>
                {a.arac === 'kirp' && <Dugme simge="rotate" disabled={kapali} onClick={dondurIste}>Döndür</Dugme>}
              </span>
            ))}
            <Dugme simge="back" disabled={kapali || gecmis.length === 0} onClick={geriAl}>Geri al</Dugme>
          </div>
          {arac === 'kirp' && (
            <div className="tc-rs-secenek" role="group" aria-label="Kırpma oranı">
              <span className="tc-sh-not">Kırp · oran:</span>
              {ORANLAR.map((o) => <Dugme key={o} aria-pressed={oran === o} onClick={() => { oranYaz(o); }}>{ORAN_ADLARI[o]}</Dugme>)}
              {durum.kirp !== null && <Dugme simge="x" onClick={() => { degistir({ ...durum, kirp: null }); }}>Kırpmayı kaldır</Dugme>}
            </div>
          )}
          {arac === 'yazi' && (
            <label className="tc-sh-alan tc-rs-secenek">
              <span>Yazı (resme dokunduğunuz yere konur)</span>
              <input type="text" value={metin} maxLength={80} onChange={(e) => { metinYaz(e.target.value); }} placeholder="Pim yönü" />
            </label>
          )}
          <canvas ref={tuval} className="tc-rs-tuval" tabIndex={0}
            aria-label={`Düzenlenen resim: ${kaynak.ad}, ${String(durum.isaretler.length)} işaret${durum.kirp === null ? '' : ', kırpıldı'}. ${arac === 'numara' || arac === 'yazi' ? 'Enter ortaya koyar.' : 'Sürükleyerek çizin.'}`}
            onPointerDown={bas} onPointerMove={tasi} onPointerUp={birak} onPointerCancel={() => { surukleYaz(null); }} onKeyDown={tus} />
        </>
      )}

      <p className={ileti?.tamam === false ? 'tc-sh-hata' : 'tc-sh-not'} role="status">{ileti?.ileti ?? ''}</p>
      {asil !== null && adim?.medya.some((m) => m.ozet === asil.ozet) === true && (
        <div className="tc-rs-secenek">
          <span className="tc-sh-not">{`Asıl resim (${asil.ad}) adımda duruyor; gizlemek için düzenlediyseniz kaldırın. Yayındaki sürüm onu yeni sürüm yayınlanana kadar gösterir.`}</span>
          <Dugme simge="trash" onClick={() => { asiliKaldir(asil.ozet); asilYaz(null); iletiYaz({ tamam: true, ileti: `${asil.ad} adımdan kaldırıldı; Taslağı kaydet ile kaydedilir.` }); }}>Asıl resmi adımdan kaldır</Dugme>
        </div>
      )}
      <p className="tc-sh-not">Asıl resim değişmez; düzenlenen kopya adıma eklenir. Numaralar sırayla artar.</p>
      <div className="tc-sh-araclar tc-rs-alt">
        <Dugme disabled={kaynak === null || mesgul !== 'yok'} onClick={vazgec}>Vazgeç</Dugme>
        <Dugme simge="plus" disabled={ekleNedeni !== null || mesgul !== 'yok'} yukleniyor={mesgul === 'ekleme'} title={ekleNedeni ?? undefined}
          onClick={kopyayiEkle}>Kopyayı adıma ekle</Dugme>
      </div>
      {kaynak !== null && ekleNedeni !== null && <p className="tc-sh-not">{ekleNedeni}</p>}

      <OnayPenceresi acik={donmeOnayi} baslik="Döndürülsün mü?" onayMetni="Döndür" onayla={() => { donmeOnayiYaz(false); degistir(dondur(durum)); }} vazgec={() => { donmeOnayiYaz(false); }}>
        <p>Döndürünce kırpma ve işaretler kalkar; Geri al ile dönebilirsiniz.</p>
      </OnayPenceresi>
    </div>
  );
}
