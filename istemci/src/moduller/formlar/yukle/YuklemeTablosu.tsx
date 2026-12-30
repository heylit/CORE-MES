import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { YonetimBelgesiSatiri, YonetimSecenekleri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TURLERI, YONETIM_BELGESI_TUR_ADLARI, YONETIM_DOSYA_TUR_ADLARI, YONETIM_YUKLEME_SATIRI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import {
  Bant, Dugme, HucreTablosu, Ilerleme, Menu, Pencere, Simge, type HucreTabloKolu, type HucreTabloSutunu, type SatirHali, type SatirIstegi, type TabloMesaji,
} from '../../../ortak/arayuz/index.ts';
import { AyrilmaSorusu, useAyrilmaUyarisi } from '../../../ortak/rota/ayrilma-uyarisi.tsx';
import { anahtarlar } from '../anahtarlar.ts';
import { komutHatasi } from '../belgeler/BelgePencereleri.tsx';
import { KABUL_EDILEN } from '../belgeler/dosya-sec.ts';
import { RolSecimi } from '../RolSecimi.tsx';
import { useSiraliIs } from '../sirali-is.ts';
import { YeniBolum } from '../YeniBolum.tsx';
import { birakilanlariAl, dosyalardan, dosyalariOku, useDosyaBirak, type GelenDosya } from './dosya-al.ts';
import {
  KITLELER, bekliyorMu, bosMu, bosSatir, deger, degisenler, denetle, dosyaBirlestir, hucreCoz, kayitSatiri, kilit, olayUygula, onayliTur, siradakiKod, sistemOnerileri, turAdi, yazilirMi,
  type Alan, type Satir, type Sonuc, type SonucTuru,
} from './kurallar.ts';
import { satirDuzelt, satirYukle, type Yazilan } from './yazim.ts';
import './yukle.css';

const HAL: Readonly<Partial<Record<SonucTuru, SatirHali['tur']>>> = { yeni: 'iyi', revizyon: 'iyi', degisti: 'iyi', eksik: 'uyari', hata: 'hata', ayni: 'bitti', eski: 'bitti' };
const IYI: ReadonlySet<SonucTuru> = new Set(['yeni', 'revizyon', 'degisti']);
const TUR_ONERILERI = YONETIM_BELGESI_TURLERI.map((t) => ({ metin: YONETIM_BELGESI_TUR_ADLARI[t], ad: YONETIM_BELGESI_TUR_ADLARI[t] }));
const KITLE_ONERILERI = KITLELER.map((k) => ({ metin: k, ad: k }));
const SONUC_ADI: readonly (readonly [Yazilan, string])[] = [['yururlukte', 'yürürlükte'], ['onayda', 'onaya gitti'], ['taslak', 'taslak'], ['degisti', 'değişti'], ['vardi', 'zaten vardı']];

interface Ozellikler {
  kayitlar: readonly YonetimBelgesiSatiri[]; formKodlari: readonly string[]; geriCevrilenKodlar: readonly string[]; secenekler: YonetimSecenekleri;
  // Tabloda düzeltmek için seçilen belgeler; boşsa tablo dosya bekler.
  secilen: readonly number[]; bolumAcar: boolean; bitti: () => void;
}

export function YuklemeTablosu({ kayitlar, formKodlari, geriCevrilenKodlar, secenekler, secilen, bolumAcar, bitti }: Ozellikler) {
  const istemci = useQueryClient();
  const { bolumler, roller } = secenekler;
  const duzelt = secilen.length > 0;
  const [satirlar, satirlarYaz] = useState<readonly Satir[]>(() => kayitlar.filter((b) => secilen.includes(b.id) && b.durum !== 'kaldirildi').map(kayitSatiri));
  const [gecmis, gecmisYaz] = useState<{ geri: (readonly Satir[])[]; ileri: (readonly Satir[])[] }>({ geri: [], ileri: [] });
  const [alinmayan, alinmayanYaz] = useState<readonly { ad: string; neden: string }[]>([]);
  const [mesaj, mesajYaz] = useState<TabloMesaji | null>(null);
  const [etkin, etkinYaz] = useState<string | null>(null);
  const [okunan, okunanYaz] = useState<number | null>(null);
  const [pencere, pencereYaz] = useState<'ozet' | 'cikis' | 'bolum' | null>(null);
  const [gorenRoller, gorenRollerYaz] = useState<number[]>([]);
  const [yazilanlar, yazilanlarYaz] = useState<readonly Yazilan[] | null>(null);
  const surumler = useRef(new Map<number, number>());
  const kol = useRef<HucreTabloKolu>(null);
  const [dosyaSec, klasorSec] = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];

  const ortam = useMemo(() => ({ kayitlar, formKodlari, geriCevrilenKodlar, bolumler, bugun: tesisGunu(new Date()) }), [kayitlar, formKodlari, geriCevrilenKodlar, bolumler]);
  const sonuclar = useMemo(() => denetle(satirlar, ortam), [satirlar, ortam]);
  const yazilanTurleri = useRef<Yazilan[]>([]);
  const { durum, baslat, durdur } = useSiraliIs<{ s: Satir; x: Sonuc }>(async ({ s, x }) => {
    const r = await (s.kayit === null ? satirYukle(s, x, { bolumler, gorenRoller }) : satirDuzelt(s, x, { bolumler, gorenRoller }, surumler.current));
    if (r.tur !== 'olmadi') yazilanTurleri.current.push(r.yazilan);
    return r;
  }, (h) => komutHatasi(h, 'Kaydedilemedi.'));
  const suruyor = durum.calisiyor;

  const yaz = (l: readonly Satir[]) => { gecmisYaz((g) => ({ geri: [...g.geri.slice(-99), satirlar], ileri: [] })); satirlarYaz(l); yazilanlarYaz(null); };
  const al = async (l: readonly GelenDosya[]) => {
    if (l.length === 0) return;
    okunanYaz(0);
    yazilanlarYaz(null);
    const o = await dosyalariOku(l, bolumler, okunanYaz);
    okunanYaz(null);
    alinmayanYaz(o.alinmayan);
    satirlarYaz((once) => {
      const birlesen = dosyaBirlestir(once, o.satirlar);
      // Belgenin satırı bölünmez; sığmayan satır bütünüyle dışarıda kalır.
      if (birlesen.length > YONETIM_YUKLEME_SATIRI) mesajYaz({ tur: 'uyari', metin: `Bir seferde en çok ${String(YONETIM_YUKLEME_SATIRI)} satır alınır; ${String(birlesen.length - YONETIM_YUKLEME_SATIRI)} satır alınmadı, bunları kaydettikten sonra bırakın.` });
      return birlesen.slice(0, YONETIM_YUKLEME_SATIRI);
    });
    gecmisYaz({ geri: [], ileri: [] });
  };
  const okunuyor = okunan !== null;
  const ustunde = useDosyaBirak(!suruyor && !okunuyor, (l) => { void al(l); });
  // Kütüphaneye bırakılan dosyalar tablo açılınca bir kez okunur
  useEffect(() => { void al(birakilanlariAl()); }, []);

  // Dosyasız kod da yazılabilsin diye altta boş satır durur.
  const [bos] = useState(() => Array.from({ length: 200 }, () => bosSatir()));
  const gorunen = [...satirlar, ...bos.filter((b) => !satirlar.some((s) => s.id === b.id)).slice(0, Math.max(3, 9 - satirlar.length))];
  const sonucu = (s: Satir) => sonuclar.get(s.id);
  const say = (t: SonucTuru) => satirlar.filter((s) => sonucu(s)?.tur === t).length;
  const yazilacak = satirlar.flatMap((s) => { const x = sonucu(s); return x !== undefined && yazilirMi(x) ? [{ s, x }] : []; });
  const bekleyen = satirlar.filter((s) => bekliyorMu(sonucu(s)));
  const kodsuz = satirlar.filter((s) => s.kayit === null && !bosMu(s) && deger(s, 'kod') === '' && s.celiski?.alan !== 'kod' && turAdi(deger(s, 'tur')) !== null && deger(s, 'bolum') !== '');
  const kirli = satirlar.filter((s) => (s.kayit === null ? !bosMu(s) && sonucu(s)?.tur !== 'ayni' && sonucu(s)?.tur !== 'eski' : sonucu(s)?.tur !== 'duruyor')).length;
  useAyrilmaUyarisi(duzelt ? 'Tabloda düzenleme' : 'Dosya yükleme', kirli > 0);

  const numaraVer = () => {
    const kodlar = [...kayitlar.map((k) => k.numara), ...formKodlari, ...satirlar.map((s) => deger(s, 'kod')).filter((x) => x !== '')];
    let verilmeyen = 0;
    yaz(satirlar.map((s) => {
      if (!kodsuz.includes(s)) return s;
      const [t, b] = [turAdi(deger(s, 'tur')), bolumler.find((x) => x.ad === deger(s, 'bolum'))];
      const kod = t === null || b === undefined ? null : siradakiKod(t, b, kodlar);
      if (kod === null) { verilmeyen++; return s; }
      kodlar.push(kod);
      return { ...s, h: { ...s.h, kod } };
    }));
    if (verilmeyen > 0) mesajYaz({ tur: 'uyari', metin: `${String(verilmeyen)} satıra kod verilemedi: kod düzenini gösteren kayıt yok. İlk kodu elle yazın.` });
  };
  const satirIste = (istek: SatirIstegi, ids: string[]) => {
    const secili = new Set(ids);
    if (istek === 'sil') {
      if (satirlar.some((s) => secili.has(s.id) && s.kayit !== null)) mesajYaz({ tur: 'bilgi', metin: 'Belge silinmedi, yalnız tablodan çıktı. Yürürlükten kaldırma belgenin sayfasındadır.' });
      yaz(satirlar.filter((s) => !secili.has(s.id)));
      return;
    }
    if (istek !== 'ekle' && istek !== 'cogalt') return;
    const i = satirlar.findLastIndex((s) => secili.has(s.id));
    const kaynak = satirlar[i];
    yaz([...satirlar.slice(0, i + 1), bosSatir(istek === 'cogalt' && kaynak !== undefined ? { h: { ...kaynak.okunan, ...kaynak.h, kod: '' } } : {}), ...satirlar.slice(i + 1)]);
  };
  const git = (s: Satir) => { kol.current?.git(s.id, sonucu(s)?.hucre ?? 'kod'); };
  const sonraki = () => {
    const yer = satirlar.findIndex((s) => s.id === etkin);
    const y = bekleyen.find((s) => satirlar.indexOf(s) > yer) ?? bekleyen[0];
    if (y !== undefined) git(y);
  };
  const kaydet = async () => {
    pencereYaz(null);
    yazilanTurleri.current = [];
    const r = await baslat(yazilacak);
    const bitenler = new Map([...r].map(([{ s }, y]) => [s.id, y] as const));
    satirlarYaz((l) => l.flatMap((s) => { const y = bitenler.get(s.id); return y === undefined ? [s] : y.tur === 'olmadi' ? [{ ...s, sunucu: y.not ?? 'Kaydedilemedi.' }] : []; }));
    gecmisYaz({ geri: [], ileri: [] });
    yazilanlarYaz(yazilanTurleri.current);
    void istemci.invalidateQueries({ queryKey: anahtarlar.belgeler });
  };

  const kontrol = (x: Sonuc | undefined) => (x === undefined || x.kisa === '' ? null : (
    <span className="tc-frm-kontrolu" data-tur={IYI.has(x.tur) ? 'iyi' : x.tur}><Simge ad={IYI.has(x.tur) || x.tur === 'ayni' ? 'check' : x.tur === 'taslak' || x.tur === 'eski' ? 'file' : 'alert'} boyut="k" /><span>{x.kisa}</span></span>
  ));
  const dosyaTurleri = (s: Satir) => {
    if (s.kayit === null) return s.dosyalar.map((d) => ({ tur: d.tur, ad: d.ad }));
    const d = kayitlar.find((k) => k.id === s.kayit)?.dosya ?? null;
    return d === null ? [] : [d.tur, d.es].filter((t) => t !== null).map((tur) => ({ tur, ad: YONETIM_DOSYA_TUR_ADLARI[tur] }));
  };
  const sutunlar: HucreTabloSutunu<Satir>[] = [
    { anahtar: '_kontrol', baslik: 'Kontrol', en: 158, kilitli: true, ciz: (s) => kontrol(sonucu(s)) },
    { anahtar: 'kod', baslik: 'Kod', en: 142, sabit: true, esAdlar: ['Form kodu', 'Doküman no', 'No', 'Belge no'] },
    { anahtar: 'ad', baslik: 'Ad', en: 268, esAdlar: ['Form adı', 'Doküman adı', 'Belge adı'] },
    { anahtar: 'rev', baslik: 'Rev', en: 52, esAdlar: ['Rev no', 'Revizyon', 'Revizyon no'] },
    { anahtar: 'tarih', baslik: 'Rev tarihi', en: 96, esAdlar: ['Revizyon tarihi', 'Tarih'] },
    { anahtar: 'degisen', baslik: 'Ne değişti', en: 190, serbest: true, esAdlar: ['Açıklama', 'Değişiklik'] },
    { anahtar: 'tur', baslik: 'Tür', en: 100 },
    { anahtar: 'bolum', baslik: 'Bölüm', en: 128, esAdlar: ['Kategori', 'Departman'] },
    { anahtar: '_dosya', baslik: 'Dosya', en: 118, kilitli: true, ciz: (s) => <span className="tc-frm-cipler">{dosyaTurleri(s).map((d) => <span key={d.tur} className="tc-frm-cip" data-tur={d.tur} title={d.ad}>{YONETIM_DOSYA_TUR_ADLARI[d.tur]}</span>)}</span> },
    { anahtar: 'kitle', baslik: 'Kim görür', en: 110, esAdlar: ['Görenler'] },
    { anahtar: 'sistem', baslik: 'Sistemdeki karşılığı', en: 190 },
  ];
  const hedefi = (s: Satir | null) => (s === null || s.kayit === null ? null : kayitlar.find((k) => k.id === s.kayit) ?? null);
  const bosTablo = satirlar.length === 0;
  const varis = (v: Sonuc['varis']) => yazilacak.filter((y) => y.x.varis === v);
  const kisitli = yazilacak.filter((y) => y.x.hedef === null && deger(y.s, 'kitle') === KITLELER[1]).length;
  const rolIster = yazilacak.some((y) => deger(y.s, 'kitle') === KITLELER[1] && (y.s.kayit === null ? y.x.hedef === null : degisenler(y.s).includes('kitle')));
  const herkese = yazilacak.filter((y) => y.x.hedef === null && y.x.varis !== 'taslak' && onayliTur(y.s) && deger(y.s, 'kitle') === KITLELER[0]).length;
  const yeniYururluk = varis('yururluk').filter((y) => y.x.tur === 'yeni').length;
  const sayilar = [[say('yeni'), 'yeni'], [say('revizyon'), 'yeni revizyon'], [say('degisti'), 'değişen'], [say('taslak'), 'taslak'], [say('ayni'), 'zaten var'], [say('eski'), 'eski revizyon']] as const;
  return (
    <div className="tc-frm-yukle" data-birak={ustunde || undefined}>
      <div className="tc-frm-yukle-bas">
        <button type="button" className="tc-frm-geri-bag" onClick={() => { if (kirli > 0) pencereYaz('cikis'); else bitti(); }}><Simge ad="chev-left" boyut="k" />Formlar Merkezi</button>
        <h2>{duzelt ? 'Tabloda düzenle' : 'Dosya yükle'}</h2>
        <span className="tc-frm-yukle-bosluk" />
        <input ref={dosyaSec} type="file" multiple hidden aria-label="Dosya seç" accept={KABUL_EDILEN} onChange={(e) => { const l = dosyalardan(e.target.files); e.target.value = ''; void al(l); }} />
        <input ref={klasorSec} type="file" multiple hidden aria-label="Klasör seç" {...{ webkitdirectory: '' }} onChange={(e) => { const l = dosyalardan(e.target.files); e.target.value = ''; void al(l); }} />
        <Menu etiket="Dosya ekle" metin="Dosya ekle" simge="upload" pasif={suruyor || okunuyor} ogeler={[
          { anahtar: 'dosya', baslik: 'Dosya seç', simge: 'file', sec: () => dosyaSec.current?.click() }, { anahtar: 'klasor', baslik: 'Klasör seç', simge: 'layers', sec: () => klasorSec.current?.click() },
          ...(bolumAcar ? [{ anahtar: 'bolum', baslik: 'Yeni bölüm', simge: 'plus' as const, sec: () => { pencereYaz('bolum'); } }] : []),
        ]} />
        {suruyor ? <Dugme onClick={durdur}>Durdur</Dugme> : <Dugme tur="birincil" simge="check" disabled={yazilacak.length === 0 || okunuyor} onClick={() => { pencereYaz('ozet'); }}>{`Kaydet (${String(yazilacak.length)})`}</Dugme>}
      </div>
      {suruyor && <div role="status" className="tc-frm-yigin"><span>{`${String(durum.biten)} / ${String(durum.toplam)} satır kaydedildi`}</span><Ilerleme deger={durum.biten} en={durum.toplam} etiket="Kaydedilen satır" /></div>}
      {!suruyor && durum.kesildi && <Bant ton="uyari">{`Bağlantı ya da oturum kesildi. ${String(yazilacak.length)} satır tabloda duruyor; yeniden Kaydet'e basınca kaldığı yerden sürer.`}</Bant>}
      {!suruyor && yazilanlar !== null && yazilanlar.length > 0 && (
        <Bant ton="tamam" eylem={<Dugme simge="list" onClick={() => { if (kirli > 0) pencereYaz('cikis'); else bitti(); }}>Listede göster</Dugme>}>
          {`${String(yazilanlar.length)} satır bitti: ${SONUC_ADI.flatMap(([t, ad]) => { const n = yazilanlar.filter((y) => y === t).length; return n === 0 ? [] : [`${String(n)} ${ad}`]; }).join(', ')}.${bekleyen.length > 0 ? ` ${String(bekleyen.length)} satır düzeltme bekliyor, tabloda duruyor.` : ''}`}
        </Bant>
      )}
      {alinmayan.length > 0 && (
        <Bant ton="uyari" baslik={`${String(alinmayan.length)} dosya alınmadı`} eylem={<Dugme onClick={() => { alinmayanYaz([]); }}>Tamam</Dugme>}>
          <div className="tc-frm-alinmayan">{alinmayan.map((a, i) => <div key={`${a.ad} ${String(i)}`}><b>{a.ad}</b>: {a.neden}</div>)}</div>
        </Bant>
      )}
      {okunuyor && <p role="status">{`Dosyalar okunuyor (${String(okunan)})`}</p>}
      {bosTablo && !okunuyor && yazilanlar === null && (
        <div className="tc-frm-birak">
          <Simge ad="upload" />
          <b>Word, Excel, PowerPoint ve PDF dosyalarını ya da klasörü buraya bırakın</b>
          <small>Kod, ad, revizyon ve tarih dosyanın adından ve üst bilgisinden dolar; tabloda düzeltirsiniz.</small>
          <span className="tc-frm-satir"><Dugme simge="file" onClick={() => dosyaSec.current?.click()}>Dosya seç</Dugme><Dugme simge="layers" onClick={() => klasorSec.current?.click()}>Klasör seç</Dugme></span>
        </div>
      )}
      {!(bosTablo && yazilanlar !== null) && (
        <HucreTablosu<Satir>
          etiket="Form ve belge bilgileri" satirlar={gorunen} kimlik={(s) => s.id} sutunlar={sutunlar} yazabilir={!suruyor && !okunuyor} kol={kol}
          oku={(s, k) => (k === '_kontrol' ? sonucu(s)?.kisa ?? '' : k === '_dosya' ? dosyaTurleri(s).map((d) => d.ad).join(', ') : deger(s, k as Alan))}
          degistir={(o) => {
            const varlar = new Set(satirlar.map((s) => s.id));
            yaz(olayUygula([...satirlar, ...bos.filter((b) => !varlar.has(b.id) && o.hucreler.some((h) => h.satir === b.id && h.deger !== ''))], o));
          }}
          coz={(s, k, m) => hucreCoz(k as Alan, m, bolumler, hedefi(s))}
          kapali={(s, k) => { const b = hedefi(s); return b === null ? null : kilit(b, k as Alan); }}
          oneriler={(_s, k) => (k === 'tur' ? TUR_ONERILERI : k === 'bolum' ? bolumler.map((b) => ({ metin: b.ad, ad: b.ad })) : k === 'kitle' ? KITLE_ONERILERI : k === 'sistem' ? sistemOnerileri : [])}
          hucreHali={(s, k) => {
            const x = sonucu(s);
            if (x?.hucre === k && x.neden !== '') return { tur: x.tur === 'hata' ? 'hata' : 'eksik', neden: x.neden };
            return s.kayit === null && s.h[k as Alan] === undefined && s.okunan[k as Alan] !== undefined ? { tur: 'turetilen', neden: 'Dosyadan okundu' } : null;
          }}
          satirHali={(s) => { const x = sonucu(s); const tur = x === undefined ? undefined : HAL[x.tur]; return tur === undefined ? null : { tur, ...(x?.neden ? { neden: x.neden } : {}) }; }}
          satirIste={satirIste} yeniSatirSiniri={YONETIM_YUKLEME_SATIRI - satirlar.length} mesaj={mesaj} bildir={mesajYaz} etkinDegisti={etkinYaz}
          geriAl={gecmis.geri.length === 0 || suruyor ? null : () => { gecmisYaz({ geri: gecmis.geri.slice(0, -1), ileri: [...gecmis.ileri, satirlar] }); satirlarYaz(gecmis.geri.at(-1) ?? satirlar); }}
          yinele={gecmis.ileri.length === 0 || suruyor ? null : () => { gecmisYaz({ geri: [...gecmis.geri, satirlar], ileri: gecmis.ileri.slice(0, -1) }); satirlarYaz(gecmis.ileri.at(-1) ?? satirlar); }}
          ozet={<>
            {sayilar.filter(([n]) => n > 0).map(([n, ad]) => <span key={ad}><b>{n}</b> {ad}</span>)}
            {bekleyen.length > 0 && <button type="button" className="tc-frm-bekleyen" onClick={sonraki}><Simge ad="alert" boyut="k" />{bekleyen.length} satır bekliyor: {bekleyen.length > 1 ? 'sıradakine git' : 'satıra git'}</button>}
            {kodsuz.length > 0 && <button type="button" className="tc-frm-bekleyen" data-sakin="" onClick={numaraVer}>Kodsuz {kodsuz.length} satıra sıradaki kodu ver</button>}
          </>}
        />
      )}
      {pencere === 'cikis' && <AyrilmaSorusu adlar={[`${String(kirli)} satır`]} gec={bitti} kal={() => { pencereYaz(null); }} />}
      {pencere === 'bolum' && <Pencere acik kapat={() => { pencereYaz(null); }} baslik="Yeni bölüm"><YeniBolum sonra={() => { void istemci.invalidateQueries({ queryKey: anahtarlar.belgeSecenekleri }); pencereYaz(null); }} /></Pencere>}
      {pencere === 'ozet' && (
        <Pencere acik kapat={() => { pencereYaz(null); }} baslik="Kaydetmeden önce" alt={<><Dugme onClick={() => { pencereYaz(null); }}>Tabloya dön</Dugme><Dugme tur="birincil" simge="check" onClick={() => { void kaydet(); }}>{`${String(yazilacak.length)} satırı kaydet`}</Dugme></>}>
          <ul className="tc-frm-yukle-ozet">
            {yeniYururluk > 0 && <li><b>{yeniYururluk} yeni form</b> yürürlüğe girer.</li>}
            {varis('kagittan').length > 0 && <li><b>{varis('kagittan').length} prosedür ya da talimat</b> yürürlüğe girer. Kâğıtta zaten yürürlükte olduğunu beyan edersiniz; Genel Müdür Yardımcısı'na bildirilir.</li>}
            {varis('yururluk').length - yeniYururluk > 0 && <li><b>{varis('yururluk').length - yeniYururluk} formun</b> yeni revizyonu yürürlüğe girer, eski revizyonu geçersiz olur.</li>}
            {varis('onay').length > 0 && <li><b>{varis('onay').length} belge</b> Genel Müdür Yardımcısı'nın onayına gider; onaylanana kadar yürürlüğe girmez.</li>}
            {herkese > 0 && <li><b>{herkese} prosedür, talimat ya da benzeri belgeyi</b> herkes görür. Kısıtlı olacaksa önce "Kim görür"ü değiştirin.</li>}
            {say('degisti') > 0 && <li><b>{say('degisti')} kayıtta</b> bilgi değişir.</li>}
            {say('taslak') > 0 && <li><b>{say('taslak')} taslak.</b> Revizyonu, tarihi ya da dosyası eksik ya da bakılması gerekiyor; yalnız hazırlayan ve yayımlayan görür.</li>}
            {say('ayni') + say('eski') > 0 && <li><b>{say('ayni') + say('eski')} satır</b> kaydedilmez: zaten var ya da eski revizyon.</li>}
            {bekleyen.length > 0 && <li><b>{bekleyen.length} satır</b> düzeltme bekliyor; tabloda kalır.</li>}
            {kisitli > 0 ? <li><b>{kisitli} yeni kaydı</b> yalnız seçtiğiniz roller, ötekileri herkes görür.</li> : yeniYururluk > 0 && <li><b>Yeni formları</b> herkes görür.</li>}
          </ul>
          {rolIster && <RolSecimi etiket='"Seçili roller" yazan satırları kim görsün' secili={gorenRoller} yaz={gorenRollerYaz} roller={roller.filter((r) => !r.hepGorur)} aciklama="Hazırlayan ve yayımlayan roller seçilmese de görür. Rol seçmezseniz yalnız onlar görür." />}
        </Pencere>
      )}
    </div>
  );
}
