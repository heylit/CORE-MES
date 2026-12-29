import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OnRotaMaddeleriCevabi, OnRotaMaddeleriKaydetGovdesi, OnRotaYazmaCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { CokSatir, DurumKutusu, Dugme, Girdi, KayitHatasi, Pencere, Rozet, Secim, Simge, Tablo, useBildirim, type Sutun, type TabloAraci } from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import {
  bosTaslak, degisiklikSayisi, eskiKritiklik, govdeye, hatalar as hatalariBul, kayitliKritiklikler, kopyala, KRITIKLIKLER, kritiklikAdi, MADDE_SUTUNLARI, sayiCoz, sonrakiNo,
  taslaktan, yapistir, type MaddeAlani, type MaddeSutunu, type MaddeTaslagi, type Yapistirma,
} from './on-rota-madde.ts';
import './proses.css';

let sayac = 0;
const yeniAnahtar = (): string => { sayac += 1; return `y${String(sayac)}`; };
const SAYISAL: ReadonlySet<MaddeAlani> = new Set(['maddeNo', 'adet', 'ayarDk', 'islemDk']);

// Kritiklik seçenekleri (4313 madde 1); kayıtlı eski serbest sayı yalnız o satırda "(eski)" seçeneği olarak kalır (madde 3).
const kritiklikSecenekleri = (eski: string | null) => [
  ...KRITIKLIKLER.map((k) => ({ deger: k.deger, baslik: `${k.deger} · ${k.baslik}` })),
  ...(eski === null ? [] : [{ deger: eski, baslik: `${eski} (eski)` }]),
];

interface Duzenleme { anahtar: string; alan: MaddeAlani; deger: string }

// Hücre: yazabilen basınca girdiye döner; Enter alttaki satıra, Tab sağdaki hücreye geçer, Esc vazgeçer, alandan çıkınca yazılır.
function Hucre({ t, s, hata, eski, yazabilir, duzenleme, basla, yaz, bitir }: {
  t: MaddeTaslagi; s: MaddeSutunu; hata: string | undefined; eski: boolean; yazabilir: boolean; duzenleme: Duzenleme | null;
  basla: (alan: MaddeAlani) => void; yaz: (deger: string) => void; bitir: (yon: 'alt' | 'sag' | 'vazgec' | 'cik') => void;
}) {
  const acik = duzenleme !== null && duzenleme.anahtar === t.anahtar && duzenleme.alan === s.anahtar;
  const ref = useRef<HTMLTextAreaElement & HTMLSelectElement>(null);
  // Tab ile sağa geçilen hücre yatay kayan tablonun dışında kalabilir; odaklanınca görünür alana gelir.
  useEffect(() => {
    if (!acik) return;
    ref.current?.focus();
    if (ref.current instanceof HTMLTextAreaElement) ref.current.select();
    ref.current?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [acik]);
  if (acik) {
    const tus = (o: KeyboardEvent<HTMLElement>) => {
      if (o.key === 'Escape') { o.preventDefault(); bitir('vazgec'); } else if (o.key === 'Enter' && !o.shiftKey && !o.altKey) { o.preventDefault(); bitir('alt'); } else if (o.key === 'Tab' && !o.shiftKey) { o.preventDefault(); bitir('sag'); }
    };
    if (s.anahtar === 'kritiklik') {
      return (
        <select ref={ref} className="tc-proses-om-girdi" aria-label={`Madde ${t.maddeNo} ${s.baslik}`} value={duzenleme.deger} aria-invalid={hata !== undefined || undefined}
          onChange={(o) => { yaz(o.target.value); }} onKeyDown={tus} onBlur={() => { bitir('cik'); }}>
          <option value="">—</option>
          {kritiklikSecenekleri(eski ? t.kritiklik.trim() : null).map((k) => <option key={k.deger} value={k.deger}>{k.baslik}</option>)}
        </select>
      );
    }
    return (
      <textarea ref={ref} className="tc-proses-om-girdi" aria-label={`Madde ${t.maddeNo} ${s.baslik}`} value={duzenleme.deger} rows={s.uzun ? 3 : 1}
        inputMode={SAYISAL.has(s.anahtar) ? 'decimal' : undefined} aria-invalid={hata !== undefined || undefined}
        onChange={(o) => { yaz(o.target.value); }} onKeyDown={tus} onBlur={() => { bitir('cik'); }} />
    );
  }
  const deger = t[s.anahtar];
  const icerik = deger === '' ? <span className="tc-proses-om-bos">—</span>
    : s.anahtar === 'kritiklik' ? <Rozet ton={eski || hata !== undefined ? 'hata' : 'uyari'} gorunum="cizgi">{kritiklikAdi(deger) ?? `${deger.trim()}${eski ? ' (eski)' : ''}`}</Rozet>
    : deger;
  if (!yazabilir) return <span className="tc-proses-om-deger" data-hata={hata === undefined ? undefined : ''}>{icerik}</span>;
  return (
    <button type="button" className="tc-proses-om-deger" data-hata={hata === undefined ? undefined : ''} title={hata}
      aria-label={`Madde ${t.maddeNo} ${s.baslik}: ${deger === '' ? 'boş' : s.anahtar === 'kritiklik' ? (kritiklikAdi(deger) ?? `${deger.trim()}${eski ? ' (eski)' : ''}`) : deger}${hata === undefined ? '' : `. ${hata}`}`}
      onClick={() => { basla(s.anahtar); }}>
      {icerik}
    </button>
  );
}

// Telefonda (ve isteyene) satırın 15 alanı tek formda; değişiklik listeye yazılır, sunucuya Kaydet ile gider.
export function MaddeFormu({ t, hata, eski, kapat, yaz }: {
  t: MaddeTaslagi; hata: Partial<Record<MaddeAlani, string>>; eski: boolean; kapat: () => void; yaz: (alan: MaddeAlani, deger: string) => void;
}) {
  return (
    <Pencere acik kapat={kapat} tur="yan" baslik={`Madde ${t.maddeNo} düzenle`} alt={<Dugme tur="birincil" simge="check" onClick={kapat}>Tamam</Dugme>}>
      <div className="tc-proses-om-form">
        {MADDE_SUTUNLARI.map((s) => (s.anahtar === 'kritiklik'
          ? <Secim key={s.anahtar} etiket={s.baslik} value={t.kritiklik.trim()} hata={hata.kritiklik} bosSecenek="—"
              secenekler={kritiklikSecenekleri(eski ? t.kritiklik.trim() : null)} onChange={(o) => { yaz('kritiklik', o.target.value); }} />
          : s.uzun
          ? <CokSatir key={s.anahtar} etiket={s.baslik} value={t[s.anahtar]} hata={hata[s.anahtar]} required={s.zorunlu} onChange={(o) => { yaz(s.anahtar, o.target.value); }} />
          : <Girdi key={s.anahtar} etiket={s.baslik} value={t[s.anahtar]} hata={hata[s.anahtar]} required={s.zorunlu} inputMode={SAYISAL.has(s.anahtar) ? 'decimal' : undefined}
              onChange={(o) => { yaz(s.anahtar, o.target.value); }} />))}
      </div>
    </Pencere>
  );
}

// Excel'den yapıştırma: önce kontrol; hatalı satır işaretlenir ve eklenmez, eklenenler kaydedilene kadar taslaktır.
function YapistirPenceresi({ mevcut, ilk, kapat, ekle }: { mevcut: readonly MaddeTaslagi[]; ilk: string; kapat: () => void; ekle: (satirlar: MaddeTaslagi[]) => void }) {
  const [metin, metinYaz] = useState(ilk);
  const sonuc: Yapistirma | null = metin.trim() === '' ? null : yapistir(metin, mevcut, yeniAnahtar);
  const hata = sonuc === null ? new Map<string, Partial<Record<MaddeAlani, string>>>() : hatalariBul([...mevcut, ...sonuc.satirlar]);
  const gecerli = sonuc?.satirlar.filter((t) => !hata.has(t.anahtar)) ?? [];
  const hataliSayi = (sonuc?.satirlar.length ?? 0) - gecerli.length;
  const SUT: Sutun<MaddeTaslagi>[] = MADDE_SUTUNLARI.filter((s) => sonuc?.sutunlar.includes(s.anahtar)).map((s) => ({
    anahtar: s.anahtar, baslik: s.baslik, kes: s.uzun,
    hucre: (t) => { const e = hata.get(t.anahtar)?.[s.anahtar]; return e === undefined ? (t[s.anahtar] || '—') : <span className="tc-proses-om-hatali" role="alert">{t[s.anahtar] || '—'} · {e}</span>; },
  }));
  return (
    <Pencere acik kapat={kapat} tur="tam" baslik="Excel'den yapıştır"
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={gecerli.length === 0} onClick={() => { ekle(gecerli); }}>{gecerli.length} satırı ekle</Dugme>
        </>
      )}>
      <div className="tc-proses-om-yapistir">
      <CokSatir etiket="Excel'den kopyaladığınız satırlar" rows={4} value={metin} onChange={(o) => { metinYaz(o.target.value); }}
        ipucu="Başlık satırını da kopyalarsanız sütunlar adından eşlenir; yoksa ızgaranın sırası (Kritiklik, Tür, Madde, Açıklama, ...) kullanılır." />
      {sonuc !== null && (
        <>
          <p className="tc-proses-not" role="status">
            {sonuc.satirlar.length} satır, {sonuc.sutunlar.length} sütun tanındı{sonuc.baslikli ? ' (başlıktan)' : ''}{hataliSayi > 0 ? ` · ${String(hataliSayi)} satır hatalı, eklenmez` : ''}
          </p>
          <Tablo etiket="Yapıştırılan satırlar" kip="kaydir" sutunlar={SUT} satirlar={sonuc.satirlar} satirAnahtari={(t) => t.anahtar} />
        </>
      )}
      </div>
    </Pencere>
  );
}

export function IslemTuruPenceresi({ sayi, kapat, uygula }: { sayi: number; kapat: () => void; uygula: (deger: string) => void }) {
  const [deger, degerYaz] = useState('');
  return (
    <Pencere acik kapat={kapat} baslik={`${String(sayi)} maddenin işlem türü`}
      alt={<><Dugme onClick={kapat}>Vazgeç</Dugme><Dugme tur="birincil" simge="check" onClick={() => { uygula(deger); }}>Uygula</Dugme></>}>
      <Girdi etiket="İşlem türü" value={deger} placeholder="Üretim, Dış operasyon, Markalama" onChange={(o) => { degerYaz(o.target.value); }} />
    </Pencere>
  );
}

// eBOM madde listesi (4187 a): parçanın resim notlarından çıkan satırlar, Excel tablosunun 15 sütunuyla. Operasyon değildir, matris sayılarına girmez.
// Değişiklik ekranda birikir (hücre, yapıştırma, toplu işlem); Kaydet bütün listeyi tek istekle yazar.
export function OnRotaMaddeleri({ id, tanim, yazabilir }: { id: number; tanim: string; yazabilir: boolean }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const sorgu = useQuery({ queryKey: anahtarlar.onRotaMaddeleri(id), queryFn: () => api.get<OnRotaMaddeleriCevabi>(`/proses/on-rotalar/${String(id)}/maddeler`) });
  const [liste, listeYaz] = useState<MaddeTaslagi[] | null>(null);
  const { kayit: veri, yeni } = useAcilisParcasi(sorgu.data, (v) => v?.maddeler, liste !== null);
  const [cakisma, hataYaz] = useState<string | null>(null);
  const sunucu = useMemo(() => (veri?.maddeler ?? []).map((m) => taslaktan(m, `s${String(m.maddeNo)}`)), [veri]);
  const [duzenleme, duzenlemeYaz] = useState<Duzenleme | null>(null);
  const [form, formYaz] = useState<string | null>(null);
  const [yapistirilan, yapistirilanYaz] = useState<string | null>(null);
  const [turSecili, turSeciliYaz] = useState<readonly MaddeTaslagi[] | null>(null);
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi, istekKimligiYaz] = useState(yeniIstekKimligi);
  const [arama, aramaYaz] = useState('');
  const gorunen = liste ?? sunucu;
  const kayitli = useMemo(() => kayitliKritiklikler(sunucu), [sunucu]);
  const hata = useMemo(() => hatalariBul(gorunen, kayitli), [gorunen, kayitli]);
  const eskiSayisi = gorunen.filter((t) => eskiKritiklik(t, kayitli)).length;
  const degisiklik = liste === null ? 0 : degisiklikSayisi(liste, sunucu);
  const kirli = degisiklik > 0;
  const aktarildi = sorgu.data?.durum === 'aktarildi';
  const yazar = yazabilir && !aktarildi;

  const degistir = (f: (l: MaddeTaslagi[]) => MaddeTaslagi[]) => { listeYaz((l) => f(l ?? sunucu)); };
  const hucreYaz = (anahtar: string, alan: MaddeAlani, deger: string) => { degistir((l) => l.map((t) => (t.anahtar === anahtar ? { ...t, [alan]: deger } : t))); };
  const bitir = (yon: 'alt' | 'sag' | 'vazgec' | 'cik') => {
    const d = duzenleme;
    if (d === null) return;
    if (yon !== 'vazgec') hucreYaz(d.anahtar, d.alan, d.deger);
    const i = gorunen.findIndex((t) => t.anahtar === d.anahtar);
    const j = MADDE_SUTUNLARI.findIndex((s) => s.anahtar === d.alan);
    const sonraki = yon === 'alt' ? gorunen[i + 1] : yon === 'sag' ? gorunen[i] : undefined;
    const alan = yon === 'sag' ? MADDE_SUTUNLARI[j + 1]?.anahtar : d.alan;
    duzenlemeYaz(sonraki !== undefined && alan !== undefined ? { anahtar: sonraki.anahtar, alan, deger: sonraki[alan] } : null);
  };
  const ekle = () => {
    const t = bosTaslak(yeniAnahtar(), sonrakiNo(gorunen));
    degistir((l) => [...l, t]);
    duzenlemeYaz({ anahtar: t.anahtar, alan: 'aciklama', deger: '' });
  };
  // Excel Türkçe açar (noktalı virgül, BOM); sütunlar ekrandaki sırayla, sayılar sayı olarak.
  const excelIndir = () => {
    const sutunlar = [MADDE_SUTUNLARI.find((s) => s.anahtar === 'maddeNo')!, ...MADDE_SUTUNLARI.filter((s) => s.anahtar !== 'maddeNo')];
    csvIndir(`${tanim} eBOM maddeleri`, sutunlar.map((s) => s.baslik),
      gorunen.map((t) => sutunlar.map((s) => { const v = t[s.anahtar].trim(); if (v === '') return null; if (s.tur === 'metin') return v; const n = sayiCoz(v); return n === null || Number.isNaN(n) ? v : n; })));
  };
  const geriAl = () => { listeYaz(null); duzenlemeYaz(null); hataYaz(null); };
  const kaydet = async () => {
    if (hata.size > 0) { bildirim.bildir('hata', `${String(hata.size)} maddede hatalı hücre var; kırmızı hücreleri düzeltin.`); return; }
    if (veri === undefined) return;
    gonderiliyorYaz(true);
    hataYaz(null);
    try {
      const govde: OnRotaMaddeleriKaydetGovdesi = { surum: veri.surum, maddeler: gorunen.map(govdeye) };
      await tekrarKorumaliGonder((d) => api.post<OnRotaYazmaCevabi>(`/proses/on-rotalar/${String(id)}/maddeler/kaydet`, govde,
        { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi });
      istekKimligiYaz(yeniIstekKimligi());
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      listeYaz(null);
      bildirim.bildir('tamam', `${tanim} eBOM maddeleri kaydedildi.`);
    } catch (e) {
      if (eskiSurumHatasiMi(e)) { hataYaz(hataIletisi(e, 'Maddeler kaydedilemedi.')); void istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() }); }
      else bildirim.bildir('hata', hataIletisi(e, 'Maddeler kaydedilemedi.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };

  if (sorgu.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sorgu.isError) return <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />;

  // Hücredeki ileti dokunmatikte görünmez (yalnız başlık ve ekran okuyucu); ilk hata uyarı satırına yazılır.
  const ilkHataliSatir = gorunen.find((t) => hata.has(t.anahtar));
  const ilkHataIleti = ilkHataliSatir === undefined ? undefined : MADDE_SUTUNLARI.map((s) => hata.get(ilkHataliSatir.anahtar)?.[s.anahtar]).find((e) => e !== undefined);
  const ilkHata = ilkHataliSatir === undefined || ilkHataIleti === undefined ? null : { no: ilkHataliSatir.maddeNo.trim() || '?', ileti: ilkHataIleti };
  const a = arama.trim().toLocaleLowerCase('tr');
  const satirlar = a === '' ? gorunen : gorunen.filter((t) => MADDE_SUTUNLARI.some((s) => t[s.anahtar].toLocaleLowerCase('tr').includes(a)));
  // Madde ızgaranın ilk sütunudur (satırın kimliği); geri kalanı Excel tablosunun sırasıyla.
  const sira = [MADDE_SUTUNLARI.find((s) => s.anahtar === 'maddeNo')!, ...MADDE_SUTUNLARI.filter((s) => s.anahtar !== 'maddeNo')];
  const SUT: Sutun<MaddeTaslagi>[] = [
    ...sira.map((s): Sutun<MaddeTaslagi> => ({
      anahtar: s.anahtar, baslik: s.baslik, kes: s.uzun, hizala: SAYISAL.has(s.anahtar) ? 'sag' : undefined, sabit: s.anahtar === 'maddeNo' ? 'sol' : undefined,
      kartta: s.anahtar === 'aciklama' || s.anahtar === 'islem' || s.anahtar === 'kritiklik' || s.anahtar === 'islemTuru' || s.anahtar === 'standart' ? true : undefined,
      csv: (t) => t[s.anahtar],
      hucre: (t) => (
        <Hucre t={t} s={s} hata={hata.get(t.anahtar)?.[s.anahtar]} eski={s.anahtar === 'kritiklik' && eskiKritiklik(t, kayitli)} yazabilir={yazar} duzenleme={duzenleme}
          basla={(alan) => { duzenlemeYaz({ anahtar: t.anahtar, alan, deger: t[alan] }); }}
          yaz={(deger) => { duzenlemeYaz((d) => (d === null ? d : { ...d, deger })); }} bitir={bitir} />
      ),
    })),
    ...(yazar ? [{
      anahtar: 'eylem', baslik: '', csv: false as const, kirilmaz: true, kartta: true,
      hucre: (t: MaddeTaslagi) => <Dugme simge="edit" aria-label={`Madde ${t.maddeNo} formda düzenle`} onClick={() => { formYaz(t.anahtar); }} />,
    }] : []),
  ];
  const arac: TabloAraci<MaddeTaslagi> = {
    arama: { deger: arama, degistir: aramaYaz, etiket: 'Maddelerde ara', yerTutucu: 'Açıklama, işlem, standart' },
    csv: { ad: `ebom-maddeleri-${String(id)}`, satirlar: gorunen },
    gorunum: { anahtar: 'proses-on-rota-madde' },
  };
  const toplu = {
    eylemler: [
      { anahtar: 'kopyala', baslik: 'Kopyala', simge: 'layers' as const, yap: (s: readonly MaddeTaslagi[]) => { degistir((l) => kopyala(l, s, yeniAnahtar)); } },
      { anahtar: 'islem-turu', baslik: 'İşlem türünü değiştir', simge: 'edit' as const, yap: (s: readonly MaddeTaslagi[]) => { turSeciliYaz(s); } },
      { anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, yap: (s: readonly MaddeTaslagi[]) => { const k = new Set(s.map((t) => t.anahtar)); degistir((l) => l.filter((t) => !k.has(t.anahtar))); } },
    ],
  };
  const formdaki = form === null ? undefined : gorunen.find((t) => t.anahtar === form);
  return (
    <section className="tc-proses-om" aria-label={`${tanim} eBOM maddeleri`}>
      <div className="tc-proses-om-baslik">
        <h4>eBOM maddeleri</h4>
        <small>{gorunen.length} madde{kirli ? ' · kaydedilmemiş değişiklik var' : ''}</small>
        {yazar && (
          <div className="tc-proses-nc-eylem">
            <Dugme simge="upload" onClick={() => { yapistirilanYaz(''); }}>Excel'den yapıştır</Dugme>
          </div>
        )}
        <div className="tc-proses-nc-eylem">
          <Dugme simge="download" disabled={gorunen.length === 0} onClick={excelIndir}>Excel'e indir</Dugme>
          {yazar && kirli && <Dugme simge="x" onClick={geriAl}>Değişiklikleri geri al</Dugme>}
          {yazar && (
            <Dugme tur="birincil" simge="check" disabled={!kirli} yukleniyor={gonderiliyor} onClick={() => { void kaydet(); }}>
              {kirli ? `Kaydet (${String(degisiklik)} değişiklik)` : 'Kaydet'}
            </Dugme>
          )}
        </div>
      </div>
      <KayitHatasi ileti={cakisma} yenile={yeni ? geriAl : undefined} yazilanDurur />
      {aktarildi && <p className="tc-proses-not">Rotaya aktarılmış ön rotanın maddeleri değişmez.</p>}
      {yazar && <p className="tc-proses-om-ipucu" data-genis="">Hücreye basınca yazılır: Enter alttaki satıra, Tab sağdaki hücreye geçer, Esc vazgeçer. Sütun kenarı sürüklenince genişler.</p>}
      {yazar && <p className="tc-proses-om-ipucu" data-dar="">Maddeyi kalem düğmesiyle formda düzenleyin.</p>}
      {eskiSayisi > 0 && (
        <p className="tc-proses-uyari" data-ton="uyari" role="status">
          {eskiSayisi} maddede eski serbest kritiklik sayısı var; değişmedikçe kayıt geçer. Hücreden 1 Kritik, 2 Önemli ya da 3 Standart seçince düzelir.
        </p>
      )}
      {ilkHata !== null && (
        <p className="tc-proses-uyari" data-ton="hata" role="alert">
          {hata.size} maddede hatalı hücre var; kaydetmeden önce kırmızı hücreleri düzeltin. Madde {ilkHata.no} · {ilkHata.ileti}
        </p>
      )}
      <Tablo<MaddeTaslagi> etiket="eBOM maddeleri" kip="kayit" sutunlar={SUT} satirlar={satirlar} satirAnahtari={(t) => t.anahtar} arac={arac}
        izgara={{ anahtar: 'proses-on-rota-madde' }}
        serit={(t) => (hata.has(t.anahtar) ? 'hata' : null)}
        bosMesaj={gorunen.length === 0 ? 'Madde yok. Excel tablonuzu yapıştırın ya da tek tek ekleyin.' : 'Aramaya uyan madde yok.'}
        {...(yazar ? { toplu } : {})} />
      {yazar && (
        // Excel'deki gibi tablonun son satırı: basınca yeni madde açılır; üstündeyken Ctrl+V yapıştırma penceresini doldurur.
        <button type="button" className="tc-proses-om-giris" onClick={ekle}
          onPaste={(o) => { const m = o.clipboardData.getData('text/plain'); if (m.trim() !== '') { o.preventDefault(); yapistirilanYaz(m); } }}>
          <Simge ad="plus" /><span className="tc-proses-om-giris-no">{sonrakiNo(gorunen)}</span>
          <span>Yeni madde: basıp yazın ya da Excel'den kopyaladığınızı yapıştırın (Ctrl+V)</span>
        </button>
      )}
      {formdaki !== undefined && (
        <MaddeFormu t={formdaki} hata={hata.get(formdaki.anahtar) ?? {}} eski={eskiKritiklik(formdaki, kayitli)} kapat={() => { formYaz(null); }} yaz={(alan, deger) => { hucreYaz(formdaki.anahtar, alan, deger); }} />
      )}
      {yapistirilan !== null && (
        <YapistirPenceresi mevcut={gorunen} ilk={yapistirilan} kapat={() => { yapistirilanYaz(null); }} ekle={(s) => { degistir((l) => [...l, ...s]); yapistirilanYaz(null); }} />
      )}
      {turSecili !== null && (
        <IslemTuruPenceresi sayi={turSecili.length} kapat={() => { turSeciliYaz(null); }}
          uygula={(deger) => { const k = new Set(turSecili.map((t) => t.anahtar)); degistir((l) => l.map((t) => (k.has(t.anahtar) ? { ...t, islemTuru: deger.trim() } : t))); turSeciliYaz(null); }} />
      )}
    </section>
  );
}
