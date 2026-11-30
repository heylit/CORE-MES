import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Dugme, IsaretKutusu, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { AZAMI_ADIM_MEDYASI, MEDYA_SINIRI, medyaAdresi, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import { StudyoHatasi } from './kurallar.ts';
import { enAzBoy, icerikKutusu, resimNoktasi, type Isaret, type Nokta } from './resim.ts';
import { gorunusOku, isaretleriCiz } from './resim-tuval.ts';
import { kesimiKaydet, sesBaglantisiniKapat, sesDesteklenirMi, videoBilgisi, videoDesteklenirMi, type KesimKaydi } from './video.ts';
import {
  anYazi, basYaz, bosKesim, degistiMi, gorunenIsaretler, kesimeSigdir, kesimHatasi, kesimSuresi, sonYaz, videoIsaretiEkle, videoIsaretiSil,
  type KesDurumu, type VideoIsaretTuru,
} from './video-kes.ts';
import { studyoHataIletisi } from './veri.ts';

// Talimat videosu düzenleyicisi (3846 dilim 3, stüdyonun Video sekmesi): başlangıç ve bitişle kes, zamanlı ok, daire ve yazı koy.
// Asıl video değişmez: kopya tarayıcıda yeniden oynatılıp MP4 kaydedilir ve taslağın adımına eklenir. Telefonda yalnız izlenir.
// Ses isteğe bağlıdır ve varsayılan kapalıdır (atölye gürültüsü kopyaya girmesin); anlatımlı videoda işaretlenince videonun kendi sesi kopyaya girer.

const ARACLAR: readonly { arac: VideoIsaretTuru; ad: string; simge: SimgeAdi }[] = [
  { arac: 'ok', ad: 'Ok', simge: 'next' },
  { arac: 'daire', ad: 'Daire', simge: 'target' },
  { arac: 'yazi', ad: 'Yazı', simge: 'edit' },
];
const TUR_ADI: Record<Isaret['tur'], string> = { ok: 'Ok', daire: 'Daire', kutu: 'Kutu', numara: 'Numara', yazi: 'Yazı', mozaik: 'Gizle' };

interface Kaynak { adres: string; ad: string; ozet: string | null; sure: number; en: number; boy: number }

interface Ozellikler {
  adimlar: readonly AdimTaslagi[];
  adimNo: number;
  adimSec: (adimNo: number) => void;
  kapali: boolean;
  sahneVideosu: (() => Promise<Blob>) | null;
  sahneNedeni: string | null;
  ekle: (blob: Blob, ad: string) => Promise<string>;
  asiliKaldir: (ozet: string) => void;
}

const saniyeYazi = (sn: number): string => sn.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const adSade = (ad: string) => ad.replace(/\.[a-z0-9]+$/i, '').slice(0, 100);

export function VideoDuzenleyici({ adimlar, adimNo, adimSec, kapali, sahneVideosu, sahneNedeni, ekle, asiliKaldir }: Ozellikler) {
  const [kaynak, kaynakYaz] = useState<Kaynak | null>(null);
  const [kesim, kesimYaz] = useState<KesDurumu>(bosKesim(0));
  const [an, anYaz] = useState(0);
  const [oynuyor, oynuyorYaz] = useState(false);
  const [arac, aracYaz] = useState<VideoIsaretTuru>('ok');
  const [metin, metinYaz] = useState('');
  const [surukle, surukleYaz] = useState<{ bas: Nokta; son: Nokta } | null>(null);
  const [ileti, iletiYaz] = useState<{ tamam: boolean; ileti: string } | null>(null);
  const [mesgul, mesgulYaz] = useState<'yok' | 'acma' | 'kayit' | 'ekleme'>('yok');
  const [gecen, gecenYaz] = useState(0);
  const [asil, asilYaz] = useState<{ ozet: string; ad: string } | null>(null);
  const sesVar = sesDesteklenirMi();
  const [ses, sesYaz] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const ortu = useRef<HTMLCanvasElement>(null);
  const kayit = useRef<KesimKaydi | null>(null);
  const adim = adimlar[adimNo];
  const videolar = adim?.medya.filter((m) => m.tur === 'video') ?? [];
  const medyaSayisi = adim?.medya.length ?? 0;
  const bos = mesgul === 'yok';

  // Yerel adres kaynak değişince ya da sekme kapanınca bırakılır.
  useEffect(() => () => { if (kaynak?.adres.startsWith('blob:')) URL.revokeObjectURL(kaynak.adres); }, [kaynak]);

  // Video öğesi yalnız kaynak varken durur; öğe kalkınca ses bağlamı kapatılır (kaynak değişince öğe aynı kalır, bağlam da).
  const acikKaynak = kaynak !== null;
  useEffect(() => {
    const v = video.current;
    return () => { if (v !== null) sesBaglantisiniKapat(v); };
  }, [acikKaynak]);
  // Önizleme seçilen kipte duyulur: ses kopyaya girecekse oynatırken de duyulur. Kayıttan sonra da bu kipe döner.
  useEffect(() => { if (video.current !== null && mesgul === 'yok') video.current.muted = !(sesVar && ses); }, [kaynak, ses, sesVar, mesgul]);

  // Örtü tuvali o anda görünen işaretleri ve çizilmekte olanı çizer; video pikseliyle aynı boyuttadır.
  useEffect(() => {
    const t = ortu.current;
    if (t === null || kaynak === null) return;
    t.width = kaynak.en;
    t.height = kaynak.boy;
    const c = t.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, t.width, t.height);
    const taslak: Isaret[] = surukle === null || arac === 'yazi' ? [] : [{ tur: arac, bas: surukle.bas, son: surukle.son }];
    isaretleriCiz(c, [...gorunenIsaretler(kesim.isaretler, an), ...taslak], kaynak, gorunusOku(t));
  });

  const ac = (yukle: () => Promise<{ adres: string; ad: string }>, ozet: string | null = null) => {
    mesgulYaz('acma'); iletiYaz(null); asilYaz(null);
    (async () => {
      const { adres, ad } = await yukle();
      const b = await videoBilgisi(adres);
      kaynakYaz({ adres, ad, ozet, ...b });
      kesimYaz(bosKesim(Number.isFinite(b.sure) ? b.sure : 0)); anYaz(0); oynuyorYaz(false);
    })().catch((h: unknown) => { iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Video açılamadı.') }); }).finally(() => { mesgulYaz('yok'); });
  };
  const dosyaSecildi = (dosya: File | undefined) => {
    if (dosya === undefined) return;
    if (dosya.type !== 'video/mp4') { iletiYaz({ tamam: false, ileti: 'Yalnız MP4 video açılır.' }); return; }
    ac(() => Promise.resolve({ adres: URL.createObjectURL(dosya), ad: dosya.name }));
  };
  const blobdan = async (al: () => Promise<Blob>, ad: string) => ({ adres: URL.createObjectURL(await al()), ad });
  const adimVideosu = async (ozet: string): Promise<Blob> => {
    const c = await fetch(medyaAdresi(ozet), { credentials: 'same-origin' });
    if (!c.ok) throw new StudyoHatasi('Video sunucudan okunamadı; yeni yüklendiyse önce Taslağı kaydet.');
    return c.blob();
  };

  const git = (sn: number) => {
    const v = video.current;
    const t = Math.max(0, Math.min(kaynak?.sure ?? 0, sn));
    if (v) v.currentTime = t;
    anYaz(t);
  };
  const oynat = () => {
    const v = video.current;
    if (!v) return;
    if (oynuyor) { v.pause(); oynuyorYaz(false); return; }
    if (v.currentTime < kesim.bas || v.currentTime >= kesim.son) v.currentTime = kesim.bas;
    void v.play().then(() => { oynuyorYaz(true); }).catch(() => { iletiYaz({ tamam: false, ileti: 'Video oynatılamadı.' }); });
  };
  const zamanAkti = () => {
    const v = video.current;
    if (!v) return;
    anYaz(v.currentTime);
    // Önizleme kesilen bölümde durur: kopyada ne olacaksa o görünür.
    if (oynuyor && v.currentTime >= kesim.son) { v.pause(); oynuyorYaz(false); }
  };
  const sonuc = (r: KesDurumu | { hata: string }, tamam: string) => {
    if ('hata' in r) { iletiYaz({ tamam: false, ileti: r.hata }); return; }
    const sigan = kesimeSigdir(r);
    const dusen = r.isaretler.length - sigan.isaretler.length;
    kesimYaz(sigan);
    iletiYaz({ tamam: true, ileti: `${tamam}${dusen > 0 ? ` Bölüm dışında kalan ${String(dusen)} işaret kaldırıldı.` : ''}` });
  };

  const isaretKoy = (isaret: Isaret) => {
    const r = videoIsaretiEkle(kesim, isaret, an);
    if ('hata' in r) iletiYaz({ tamam: false, ileti: r.hata });
    else { kesimYaz(r); iletiYaz({ tamam: true, ileti: `${TUR_ADI[isaret.tur]} ${anYazi(an)}'den ${saniyeYazi(r.isaretler[r.isaretler.length - 1]?.sure ?? 0)} sn görünür.` }); }
  };
  const nokta = (e: PointerEvent<HTMLCanvasElement>): Nokta | null => {
    if (kaynak === null) return null;
    const t = e.currentTarget;
    const k = t.getBoundingClientRect();
    const ic = icerikKutusu(k.width, k.height, kaynak.en, kaynak.boy);
    return resimNoktasi({ x: e.clientX - k.left - ic.x, y: e.clientY - k.top - ic.y }, ic.en, ic.boy, { x: 0, y: 0, en: kaynak.en, boy: kaynak.boy });
  };
  const bas = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = nokta(e);
    if (p === null || kapali || !bos) return;
    if (arac === 'yazi') { isaretKoy({ tur: 'yazi', yer: p, metin }); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    surukleYaz({ bas: p, son: p });
  };
  const tasi = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = surukle === null ? null : nokta(e);
    if (p !== null && surukle !== null) surukleYaz({ bas: surukle.bas, son: p });
  };
  const birak = () => {
    if (surukle === null || kaynak === null || arac === 'yazi') return;
    surukleYaz(null);
    if (Math.hypot(surukle.son.x - surukle.bas.x, surukle.son.y - surukle.bas.y) < enAzBoy(kaynak.en, kaynak.boy)) {
      iletiYaz({ tamam: false, ileti: 'Sürükleyerek çizin; tek dokunuş yalnız yazı koyar.' });
      return;
    }
    isaretKoy({ tur: arac, bas: surukle.bas, son: surukle.son });
  };
  const tus = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || kaynak === null || kapali || arac !== 'yazi') return;
    e.preventDefault();
    isaretKoy({ tur: 'yazi', yer: { x: kaynak.en / 2, y: kaynak.boy / 2 }, metin });
  };

  const ekleNedeni = kapali ? 'Bu talimatı değiştirme yetkiniz yok.'
    : kaynak === null ? 'Önce bir video açın.'
      : !videoDesteklenirMi() ? 'Bu tarayıcı MP4 kaydedemiyor; kopya için Chrome ya da Edge kullanın.'
        : adim === undefined ? 'Adım bulunamadı.'
          : medyaSayisi >= AZAMI_ADIM_MEDYASI ? `Bu adımda ${String(AZAMI_ADIM_MEDYASI)} medya var; birini Metin ve kontrol sekmesinden kaldırın.`
            : kesimHatasi(kesim, MEDYA_SINIRI.videoSaniye) ?? (kaynak.ozet !== null && !degistiMi(kesim, kaynak.sure) ? 'Video değişmedi; kesin ya da işaret koyun.' : null);
  const kopyayiEkle = () => {
    const v = video.current;
    if (v === null || kaynak === null || ekleNedeni !== null) return;
    v.pause(); oynuyorYaz(false);
    mesgulYaz('kayit'); gecenYaz(0); iletiYaz(null);
    const k = kesimiKaydet(v, kesim, gorunusOku(ortu.current ?? v), gecenYaz, sesVar && ses);
    kayit.current = k;
    (async () => {
      const blob = await k.sonuc;
      if (blob.size > MEDYA_SINIRI.videoBayt) throw new StudyoHatasi('Kopya 200 MB sınırını geçiyor; bölümü kısaltın.');
      mesgulYaz('ekleme');
      const sonucIletisi = await ekle(blob, `${adSade(kaynak.ad)}-kesik.mp4`);
      if (kaynak.ozet !== null) asilYaz({ ozet: kaynak.ozet, ad: kaynak.ad });
      kaynakYaz(null); kesimYaz(bosKesim(0));
      iletiYaz({ tamam: true, ileti: sonucIletisi });
    })().catch((h: unknown) => { iletiYaz({ tamam: false, ileti: studyoHataIletisi(h, 'Kopya eklenemedi.') }); }).finally(() => { kayit.current = null; mesgulYaz('yok'); });
  };
  const vazgec = () => { kaynakYaz(null); kesimYaz(bosKesim(0)); iletiYaz(null); };
  const kesimSn = kesimSuresi(kesim);

  return (
    <div className="tc-rs" aria-busy={!bos}>
      <div className="tc-rs-ust">
        <label className="tc-sh-alan tc-rs-adim">
          <span>Adım</span>
          <select value={adimNo} onChange={(e) => { adimSec(Number(e.target.value)); }}>
            {adimlar.map((a, i) => <option key={i} value={i}>{`${String(i + 1)}. ${a.baslik.trim() === '' ? 'Başlıksız adım' : a.baslik}`}</option>)}
          </select>
        </label>
        <span className="tc-sh-not">{`Adımın medyası ${String(medyaSayisi)} / ${String(AZAMI_ADIM_MEDYASI)}`}</span>
      </div>
      <p className="tc-sh-not tc-sh-dar">Telefonda video izlenir. Kesme ve işaretleme tablette ya da bilgisayarda.</p>

      <div className="tc-rs-kaynaklar" role="group" aria-label="Video kaynağı">
        <label className="tc-rs-dosya tc-sh-duzen">
          <Simge ad="upload" boyut="k" />Video yükle
          <input type="file" accept="video/mp4" disabled={kapali || !bos} onChange={(e) => { dosyaSecildi(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <Dugme simge="cube" className="tc-sh-duzen" disabled={kapali || sahneVideosu === null || !bos} title={sahneNedeni ?? undefined}
          onClick={() => { if (sahneVideosu) ac(() => blobdan(sahneVideosu, `adim${String(adimNo + 1)}-3b.mp4`)); }}>3B sahneden kaydet</Dugme>
        {videolar.map((m) => (
          <Dugme key={m.ozet} simge="play" disabled={!bos} onClick={() => { ac(() => blobdan(() => adimVideosu(m.ozet), m.ad), m.ozet); }}>{m.ad}</Dugme>
        ))}
      </div>
      {sahneVideosu === null && sahneNedeni !== null && <p className="tc-sh-not tc-sh-duzen">{`3B sahneden kaydet: ${sahneNedeni}`}</p>}

      {kaynak !== null && (
        <>
          <div className="tc-rv-oynatici">
            <video ref={video} src={kaynak.adres} muted playsInline preload="auto" aria-label={`Düzenlenen video: ${kaynak.ad}`}
              onTimeUpdate={zamanAkti} onPause={() => { oynuyorYaz(false); }} onEnded={() => { oynuyorYaz(false); }} />
            <canvas ref={ortu} className="tc-rv-ortu" tabIndex={kapali ? -1 : 0}
              aria-label={`İşaret alanı: ${String(kesim.isaretler.length)} işaret. ${arac === 'yazi' ? 'Enter yazıyı ortaya koyar.' : 'Sürükleyerek çizin.'}`}
              onPointerDown={bas} onPointerMove={tasi} onPointerUp={birak} onPointerCancel={() => { surukleYaz(null); }} onKeyDown={tus} />
          </div>
          <label className="tc-sh-alan">
            <span>{`${anYazi(an)} / ${anYazi(kaynak.sure)} · bölüm ${anYazi(kesim.bas)} - ${anYazi(kesim.son)} (${anYazi(kesimSn)})`}</span>
            <input type="range" min={0} max={kaynak.sure} step={0.1} value={an} disabled={!bos} aria-valuetext={`${anYazi(an)} / ${anYazi(kaynak.sure)}`}
              onChange={(e) => { git(Number(e.target.value)); }} />
          </label>
          <div className="tc-rs-araclar" role="toolbar" aria-label="Kesme">
            <Dugme simge={oynuyor ? 'pause' : 'play'} disabled={!bos} onClick={oynat}>{oynuyor ? 'Durdur' : 'Oynat'}</Dugme>
            <span className="tc-sh-duzen tc-rs-araclar">
              <Dugme simge="first" disabled={kapali || !bos} onClick={() => { sonuc(basYaz(kesim, an), `Başlangıç ${anYazi(an)}.`); }}>Başlangıç burası</Dugme>
              <Dugme simge="last" disabled={kapali || !bos} onClick={() => { sonuc(sonYaz(kesim, an, kaynak.sure), `Bitiş ${anYazi(an)}.`); }}>Bitiş burası</Dugme>
            </span>
          </div>
          <div className="tc-sh-duzen">
            <IsaretKutusu etiket={sesVar ? 'Ses kopyaya girsin' : 'Ses kopyaya girsin (bu tarayıcı sesli MP4 kaydedemiyor)'}
              checked={sesVar && ses} disabled={!sesVar || kapali || !bos} onChange={(e) => { sesYaz(e.target.checked); }} />
          </div>
          <div className="tc-sh-duzen tc-rs-araclar" role="toolbar" aria-label="İşaret">
            {ARACLAR.map((a) => (
              <Dugme key={a.arac} simge={a.simge} aria-pressed={arac === a.arac} disabled={kapali || !bos} onClick={() => { aracYaz(a.arac); }}>{a.ad}</Dugme>
            ))}
          </div>
          {arac === 'yazi' && (
            <label className="tc-sh-alan tc-rs-secenek tc-sh-duzen">
              <span>Yazı (videoya dokunduğunuz yere konur)</span>
              <input type="text" value={metin} maxLength={80} onChange={(e) => { metinYaz(e.target.value); }} placeholder="Tam oturt" />
            </label>
          )}
          {kesim.isaretler.length > 0 && (
            <ul className="tc-rv-isaretler" aria-label="Videodaki işaretler">
              {kesim.isaretler.map((i, n) => (
                <li key={n}>
                  <button type="button" className="tc-rv-isaret" onClick={() => { git(i.an); }}>
                    {`${TUR_ADI[i.isaret.tur]}${i.isaret.tur === 'yazi' ? ` · ${i.isaret.metin}` : ''} · ${anYazi(i.an)} · ${saniyeYazi(i.sure)} sn`}
                  </button>
                  <Dugme simge="trash" aria-label={`${String(n + 1)}. işareti sil`} disabled={kapali || !bos} onClick={() => { kesimYaz(videoIsaretiSil(kesim, n)); }} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {mesgul === 'kayit' && kaynak !== null && (
        <div className="tc-rs-secenek" role="status">
          <span>{`Kopya hazırlanıyor: video yeniden oynatılıp kaydediliyor, ${anYazi(kesimSn)}'ün ${anYazi(gecen)}'sı. Bu süre kesilen video kadardır.`}</span>
          <Dugme simge="x" onClick={() => { kayit.current?.iptal(); }}>İptal</Dugme>
        </div>
      )}
      <p className={ileti?.tamam === false ? 'tc-sh-hata' : 'tc-sh-not'} role="status">{ileti?.ileti ?? ''}</p>
      {asil !== null && adim?.medya.some((m) => m.ozet === asil.ozet) === true && (
        <div className="tc-rs-secenek tc-sh-duzen">
          <span className="tc-sh-not">{`Asıl video (${asil.ad}) adımda duruyor; kesilen kopya yerine geçecekse kaldırın. Yayındaki sürüm onu yeni sürüm yayınlanana kadar gösterir.`}</span>
          <Dugme simge="trash" onClick={() => { asiliKaldir(asil.ozet); asilYaz(null); iletiYaz({ tamam: true, ileti: `${asil.ad} adımdan kaldırıldı; Taslağı kaydet ile kaydedilir.` }); }}>Asıl videoyu adımdan kaldır</Dugme>
        </div>
      )}
      <p className="tc-sh-not tc-sh-duzen">{`Asıl video değişmez; kesilen ve işaretlenen kopya adıma eklenir (en çok ${anYazi(MEDYA_SINIRI.videoSaniye)} dk, 200 MB). ${sesVar && ses ? 'Ses kopyaya girer.' : 'Ses kopyaya girmez.'}`}</p>
      <div className="tc-sh-araclar tc-rs-alt tc-sh-duzen">
        <Dugme disabled={kaynak === null || !bos} onClick={vazgec}>Vazgeç</Dugme>
        <Dugme simge="plus" disabled={ekleNedeni !== null || !bos} yukleniyor={mesgul === 'kayit' || mesgul === 'ekleme'} title={ekleNedeni ?? undefined}
          onClick={kopyayiEkle}>Kopyayı adıma ekle</Dugme>
      </div>
      {kaynak !== null && ekleNedeni !== null && <p className="tc-sh-not tc-sh-duzen">{ekleNedeni}</p>}
    </div>
  );
}
