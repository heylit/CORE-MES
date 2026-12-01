import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Oge, OgeTuru, SablonBilgisi, SablonIcerigi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { ALAN_TIPLERI, BAGLI_KAYNAKLAR, SUTUN_TURLERI } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Secim, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FormBasligi } from './FormBasligi.tsx';
import { ImzaBlogu } from './FormOnizleme.tsx';
import {
  ALAN_TIPI_ADI, KAYNAK_ADI, OGE_BILGISI, OGE_SIRASI, OLCUM_SUTUNLARI, SUTUN_TURU_ADI, bosOge, ogeOzeti, tarihMetni,
} from './gorunum.ts';
import { useKategoriler, useRoller, useSiradakiNo, useTasarim, useTasarimListesi } from './veri.ts';
import './formlar.css';

// Sistem Ayarları > Formlar > Şirket formları (4016; yalnız yönetici, formlar.sablon-yaz). Solda sekiz öğe, ortada kâğıt düzeninde
// form, sağda seçili öğe ve şablon bilgisi. Taslak serbestçe kaydedilir; Yayınla yeni bir değişmez revizyon açar.

const DURUM_ADI = { taslak: 'Taslak', yayinda: 'Yayında', arsiv: 'Arşivde' } as const;
const satirlar = (m: string): string[] => m.split('\n').map((x) => x.trim()).filter((x) => x !== '');
const bugun = (): string => new Date().toISOString().slice(0, 10);
const yazmaIletisi = (h: unknown, yedek: string): string =>
  h instanceof ApiHatasi && h.durum === 409 && h.sunucuIletisi === null ? 'Şablon başka bir yerde değişti; sayfa yenilendi, yeniden deneyin.' : hataIletisi(h, yedek);

function OgeOzellikleri({ oge, yaz }: { oge: Oge; yaz: (o: Oge) => void }) {
  const ad = OGE_BILGISI[oge.tur].ad;
  return (
    <div className="tc-frm-yigin">
      <Girdi etiket="Başlık" aria-label={`${ad}: başlık`} required maxLength={120} value={oge.baslik} onChange={(e) => yaz({ ...oge, baslik: e.target.value })} />
      <Girdi etiket="İpucu" aria-label={`${ad}: ipucu`} maxLength={200} value={oge.ipucu ?? ''} onChange={(e) => yaz({ ...oge, ipucu: e.target.value === '' ? null : e.target.value })} />
      {oge.tur === 'alan' && (
        <>
          <Secim etiket="Tip" secenekler={ALAN_TIPLERI.map((t) => ({ deger: t, baslik: ALAN_TIPI_ADI[t] }))} value={oge.tip}
            onChange={(e) => yaz({ ...oge, tip: e.target.value as (typeof ALAN_TIPLERI)[number] })} />
          {(oge.tip === 'secim' || oge.tip === 'coklu') && (
            <CokSatir etiket="Seçenekler" ipucu="Her satıra bir seçenek." rows={4} defaultValue={oge.secenekler.join('\n')}
              onBlur={(e) => yaz({ ...oge, secenekler: satirlar(e.target.value) })} />
          )}
          {oge.tip === 'sayi' && <Girdi etiket="Birim" maxLength={12} value={oge.birim ?? ''} onChange={(e) => yaz({ ...oge, birim: e.target.value === '' ? null : e.target.value })} />}
          <IsaretKutusu etiket="Zorunlu" checked={oge.zorunlu} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />
        </>
      )}
      {oge.tur === 'bagli-alan' && (
        <>
          <Secim etiket="Kaynak" secenekler={BAGLI_KAYNAKLAR.map((k) => ({ deger: k, baslik: KAYNAK_ADI[k] }))} value={oge.kaynak}
            onChange={(e) => yaz({ ...oge, kaynak: e.target.value as (typeof BAGLI_KAYNAKLAR)[number] })} />
          <IsaretKutusu etiket="Zorunlu" checked={oge.zorunlu} onChange={(e) => yaz({ ...oge, zorunlu: e.target.checked })} />
        </>
      )}
      {oge.tur === 'kontrol-maddeleri' && (
        <>
          <CokSatir etiket="Maddeler" ipucu="Her satıra bir madde. Uygun değil seçilirse açıklama zorunludur." rows={6} defaultValue={oge.maddeler.join('\n')}
            onBlur={(e) => yaz({ ...oge, maddeler: satirlar(e.target.value) })} />
          <IsaretKutusu etiket="UD (uygulanmaz) seçeneği olsun" checked={oge.udVar} onChange={(e) => yaz({ ...oge, udVar: e.target.checked })} />
        </>
      )}
      {oge.tur === 'puan-tablosu' && (
        <>
          <CokSatir etiket="Ölçütler" ipucu="Her satıra bir ölçüt; ağırlık noktalı virgülden sonra (örnek: ORN-Teslim süresi; 2)." rows={5}
            defaultValue={oge.olcutler.map((o) => `${o.ad}; ${String(o.agirlik)}`).join('\n')}
            onBlur={(e) => yaz({ ...oge, olcutler: satirlar(e.target.value).map((s) => {
              const [a, g] = s.split(';');
              const agirlik = Math.min(10, Math.max(1, Number.parseInt((g ?? '1').trim(), 10) || 1));
              return { ad: (a ?? '').trim(), agirlik };
            }) })} />
          <Secim etiket="Ölçek" secenekler={[3, 4, 5, 10].map((n) => ({ deger: String(n), baslik: `1-${String(n)}` }))} value={String(oge.olcek)}
            onChange={(e) => yaz({ ...oge, olcek: Number(e.target.value) })} />
          <Girdi etiket="Eşik" inputMode="decimal" ipucu="Ağırlıklı ortalama bu değerin altındaysa formda uyarı çıkar; boş bırakılabilir."
            value={oge.esik === null ? '' : String(oge.esik)} onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); yaz({ ...oge, esik: e.target.value === '' || Number.isNaN(n) ? null : n }); }} />
        </>
      )}
      {oge.tur === 'tablo' && (
        <fieldset className="tc-frm-kume">
          <legend>Sütunlar</legend>
          {oge.sutunlar.map((s, i) => (
            <div key={`${String(i)}-${s.tur}`} className="tc-frm-sutun">
              <Girdi etiket={`Sütun ${String(i + 1)}`} maxLength={40} value={s.ad}
                onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, ad: e.target.value } : x)) })} />
              <Secim etiket="Tür" aria-label={`Sütun ${String(i + 1)}: tür`} secenekler={SUTUN_TURLERI.map((t) => ({ deger: t, baslik: SUTUN_TURU_ADI[t] }))} value={s.tur}
                onChange={(e) => yaz({ ...oge, sutunlar: oge.sutunlar.map((x, j) => (j === i ? { ...x, tur: e.target.value as (typeof SUTUN_TURLERI)[number] } : x)) })} />
              <Dugme simge="trash" aria-label={`Sütun ${String(i + 1)} sil`} disabled={oge.sutunlar.length === 1}
                onClick={() => yaz({ ...oge, sutunlar: oge.sutunlar.filter((_, j) => j !== i) })} />
            </div>
          ))}
          <span className="tc-frm-satir">
            <Dugme simge="plus" disabled={oge.sutunlar.length >= 10} onClick={() => yaz({ ...oge, sutunlar: [...oge.sutunlar, { ad: 'Yeni sütun', tur: 'metin' }] })}>Sütun ekle</Dugme>
            <Dugme simge="ruler" onClick={() => yaz({ ...oge, sutunlar: OLCUM_SUTUNLARI.map((s) => ({ ...s })) })}>Ölçüm tablosu yap</Dugme>
          </span>
          <p className="tc-frm-soluk">Ölçüm tablosunda nominal, ölçülen ve tolerans sütunu varsa sonuç kendiliğinden hesaplanır; tolerans dışı değer RED olur.</p>
        </fieldset>
      )}
      {oge.tur === 'sabit-metin' && <CokSatir etiket="Metin" rows={6} maxLength={4000} value={oge.metin} onChange={(e) => yaz({ ...oge, metin: e.target.value })} />}
      {oge.tur === 'ek' && (
        <Secim etiket="En çok dosya" secenekler={Array.from({ length: 10 }, (_, i) => ({ deger: String(i + 1), baslik: String(i + 1) }))} value={String(oge.enCok)}
          onChange={(e) => yaz({ ...oge, enCok: Number(e.target.value) })} />
      )}
    </div>
  );
}

function RolSecimi({ etiket, secili, yaz }: { etiket: string; secili: readonly number[]; yaz: (r: number[]) => void }) {
  const roller = useRoller();
  return (
    <fieldset className="tc-frm-kume">
      <legend>{etiket}</legend>
      <p className="tc-frm-soluk">Hiçbiri seçili değilse yetkisi olan her rol.</p>
      {roller.data === undefined
        ? <p className="tc-frm-soluk">{roller.isError ? 'Roller alınamadı.' : 'Roller yükleniyor.'}</p>
        : (
          <div className="tc-frm-roller">
            {roller.data.roller.filter((r) => r.yonetici !== true).map((r) => (
              <IsaretKutusu key={r.id} etiket={r.ad} checked={secili.includes(r.id)}
                onChange={(e) => yaz(e.target.checked ? [...secili, r.id] : secili.filter((x) => x !== r.id))} />
            ))}
          </div>
        )}
    </fieldset>
  );
}

function Tasarlayici({ veri }: { veri: SablonTasarimCevabi }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [bilgi, bilgiYaz] = useState<SablonBilgisi>(veri.bilgi);
  const [icerik, icerikYaz] = useState<SablonIcerigi>(veri.icerik);
  const [secili, seciliYaz] = useState<string | null>(veri.icerik.ogeler[0]?.anahtar ?? null);
  const [rev, revYaz] = useState({ revNo: '', revTarihi: bugun() });
  const [hata, hataYaz] = useState<string | null>(null);
  const degisti = JSON.stringify({ bilgi, icerik }) !== JSON.stringify({ bilgi: veri.bilgi, icerik: veri.icerik });
  const sonuc = (c: SablonTasarimCevabi, ileti: string) => {
    istemci.setQueryData(anahtarlar.tasarim(c.id), c);
    void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
    void istemci.invalidateQueries({ queryKey: anahtarlar.sablonlar });
    hataYaz(null);
    bildir('tamam', ileti);
  };
  const hatada = (h: unknown, yedek: string) => {
    hataYaz(yazmaIletisi(h, yedek));
    if (h instanceof ApiHatasi && h.durum === 409) void istemci.invalidateQueries({ queryKey: anahtarlar.tasarim(veri.id) });
  };
  const kaydet = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/kaydet`, { bilgi, icerik, surum: veri.surum }),
    onSuccess: (c) => sonuc(c, 'Taslak kaydedildi.'),
    onError: (h) => hatada(h, 'Taslak kaydedilemedi.'),
  });
  const yayinla = useMutation({
    mutationFn: async () => {
      const c = degisti ? await api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/kaydet`, { bilgi, icerik, surum: veri.surum }) : veri;
      return api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/yayinla`, { ...rev, surum: c.surum });
    },
    onSuccess: (c) => { revYaz({ revNo: '', revTarihi: bugun() }); sonuc(c, `Rev ${c.revizyonlar[0]?.revNo ?? ''} yayınlandı.`); },
    onError: (h) => hatada(h, 'Şablon yayınlanamadı.'),
  });
  const arsivle = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>(`/formlar/tasarim/${String(veri.id)}/arsivle`, { surum: veri.surum }),
    onSuccess: (c) => sonuc(c, 'Şablon arşive alındı.'),
    onError: (h) => hatada(h, 'Şablon arşive alınamadı.'),
  });

  const ogeler = icerik.ogeler;
  const ogeYaz = (o: Oge) => icerikYaz({ ogeler: ogeler.map((x) => (x.anahtar === o.anahtar ? o : x)) });
  const ekle = (tur: OgeTuru) => { const o = bosOge(tur); icerikYaz({ ogeler: [...ogeler, o] }); secVeGoster(o.anahtar); };
  const tasi = (i: number, yon: -1 | 1) => {
    const liste = [...ogeler];
    const a = liste[i];
    const b = liste[i + yon];
    if (a === undefined || b === undefined) return;
    liste[i] = b;
    liste[i + yon] = a;
    icerikYaz({ ogeler: liste });
  };
  const sec = ogeler.find((o) => o.anahtar === secili) ?? null;
  // Dar ekranda özellikler formun altında kalır; seçilen öğenin ayarı görünmeden seçim yapılmış sayılmaz.
  const ozellikKarti = useRef<HTMLDivElement>(null);
  const secimYapildi = useRef(false);
  useEffect(() => {
    if (!secimYapildi.current) return;
    secimYapildi.current = false;
    ozellikKarti.current?.scrollIntoView?.({ block: 'nearest' });
  }, [secili]);
  const secVeGoster = (anahtar: string) => { secimYapildi.current = true; seciliYaz(anahtar); };
  const sonRev = veri.revizyonlar[0] ?? null;
  const bekliyor = kaydet.isPending || yayinla.isPending || arsivle.isPending;

  return (
    <div className="tc-frm-tasarim-kap">
    <div className="tc-frm-tasarim">
      <section className="tc-frm-palet" aria-label="Öğe ekle">
        <h3 className="tc-frm-alt-baslik">Öğe ekle</h3>
        {OGE_SIRASI.map((t) => (
          <button key={t} type="button" className="tc-frm-palet-oge" onClick={() => ekle(t)}>
            <Simge ad={OGE_BILGISI[t].simge} boyut="k" />
            <span><strong>{OGE_BILGISI[t].ad}</strong><small>{OGE_BILGISI[t].ipucu}</small></span>
          </button>
        ))}
      </section>

      <section className="tc-frm-tuval" aria-label="Form">
        <FormBasligi ad={bilgi.ad} kod={bilgi.kod} revNo={sonRev?.revNo ?? null} revTarihi={sonRev?.revTarihi ?? null} />
        {ogeler.length === 0 && <p className="tc-frm-soluk">Şablonda henüz öğe yok. Soldaki listeden öğe ekleyin.</p>}
        <ol className="tc-frm-ogeler">
          {ogeler.map((o, i) => (
            <li key={o.anahtar} className={`tc-frm-tuval-oge${o.anahtar === secili ? ' tc-frm-secili' : ''}`}>
              <button type="button" className="tc-frm-tuval-sec" aria-pressed={o.anahtar === secili} onClick={() => secVeGoster(o.anahtar)}>
                <Simge ad={OGE_BILGISI[o.tur].simge} boyut="k" />
                <span><strong>{o.baslik}</strong><small>{ogeOzeti(o)}</small></span>
              </button>
              <span className="tc-frm-satir">
                <Dugme simge="up" aria-label={`${o.baslik} yukarı`} disabled={i === 0} onClick={() => tasi(i, -1)} />
                <Dugme simge="down" aria-label={`${o.baslik} aşağı`} disabled={i === ogeler.length - 1} onClick={() => tasi(i, 1)} />
                <Dugme simge="trash" aria-label={`${o.baslik} sil`} onClick={() => { icerikYaz({ ogeler: ogeler.filter((x) => x.anahtar !== o.anahtar) }); if (secili === o.anahtar) seciliYaz(null); }} />
              </span>
            </li>
          ))}
        </ol>
        <ImzaBlogu />
      </section>

      <section className="tc-frm-ozellik" aria-label="Özellikler">
        {sec !== null && (
          <div ref={ozellikKarti} className="tc-frm-ozellik-sec">
            <Kart baslik={`Seçili öğe: ${OGE_BILGISI[sec.tur].ad}`}>
              <OgeOzellikleri key={sec.anahtar} oge={sec} yaz={ogeYaz} />
            </Kart>
          </div>
        )}
        <Kart baslik="Yayın" baslikEki={<span className={`tc-frm-durum tc-frm-durum-${veri.durum}`}>{DURUM_ADI[veri.durum]}</span>}>
          <div className="tc-frm-yigin">
            {hata !== null && <p className="tc-frm-hata" role="alert">{hata}</p>}
            <span className="tc-frm-satir">
              <Dugme simge="check" disabled={!degisti || bekliyor} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>Taslağı kaydet</Dugme>
              <Dugme disabled={!degisti || bekliyor} onClick={() => { bilgiYaz(veri.bilgi); icerikYaz(veri.icerik); hataYaz(null); }}>Değişiklikleri geri al</Dugme>
            </span>
            <div className="tc-frm-rev">
              <Girdi etiket="Yeni rev no" required maxLength={10} value={rev.revNo} onChange={(e) => revYaz({ ...rev, revNo: e.target.value })} />
              <Girdi etiket="Rev tarihi" type="date" required value={rev.revTarihi} onChange={(e) => revYaz({ ...rev, revTarihi: e.target.value })} />
            </div>
            <span className="tc-frm-satir">
              <Dugme tur="birincil" simge="upload" disabled={rev.revNo.trim() === '' || rev.revTarihi === '' || bekliyor} yukleniyor={yayinla.isPending} onClick={() => yayinla.mutate()}>Yayınla</Dugme>
              {veri.durum === 'yayinda' && <Dugme simge="box" disabled={bekliyor} yukleniyor={arsivle.isPending} onClick={() => arsivle.mutate()}>Arşive al</Dugme>}
            </span>
            <p className="tc-frm-soluk">Yayınlanan revizyon değişmez; doldurulmuş formlar kendi revizyonlarıyla kalır.</p>
            {veri.revizyonlar.length > 0 && (
              <ul className="tc-frm-revler" aria-label="Revizyonlar">
                {veri.revizyonlar.map((r) => <li key={r.id}>{`Rev ${r.revNo} · ${tarihMetni(r.revTarihi)} · ${r.yayinlayan ?? '—'}`}</li>)}
              </ul>
            )}
          </div>
        </Kart>
        <Kart baslik="Şablon">
          <div className="tc-frm-yigin">
            <Girdi etiket="Doküman no" required maxLength={40} value={bilgi.kod} onChange={(e) => bilgiYaz({ ...bilgi, kod: e.target.value })} />
            <Girdi etiket="Form adı" required maxLength={120} value={bilgi.ad} onChange={(e) => bilgiYaz({ ...bilgi, ad: e.target.value })} />
            <BolumSecimi deger={bilgi.kategoriId} yaz={(kategoriId) => bilgiYaz({ ...bilgi, kategoriId })} />
            <Secim etiket="Sayfa" secenekler={[{ deger: 'dikey', baslik: 'A4 dikey' }, { deger: 'yatay', baslik: 'A4 yatay' }]} value={bilgi.yon}
              onChange={(e) => bilgiYaz({ ...bilgi, yon: e.target.value === 'yatay' ? 'yatay' : 'dikey' })} />
            <RolSecimi etiket="Kim doldurur" secili={bilgi.dolduranRoller} yaz={(r) => bilgiYaz({ ...bilgi, dolduranRoller: r })} />
            <RolSecimi etiket="Kim onaylar" secili={bilgi.onaylayanRoller} yaz={(r) => bilgiYaz({ ...bilgi, onaylayanRoller: r })} />
          </div>
        </Kart>
      </section>
    </div>
    </div>
  );
}

// 4102: bölümler yönetilen listedir; seçenekte kod ve ad birlikte görünür.
function BolumSecimi({ deger, yaz }: { deger: number | null; yaz: (id: number) => void }) {
  const q = useKategoriler();
  const liste = q.data?.kategoriler ?? [];
  return (
    <Secim etiket="Bölüm" required value={deger === null ? '' : String(deger)} bosSecenek={deger === null ? 'Bölüm seçin' : undefined}
      onChange={(e) => { if (e.target.value !== '') yaz(Number(e.target.value)); }}
      ipucu={q.isSuccess && liste.length === 0 ? 'Önce Form bölümleri ayarında bölüm ekleyin.' : undefined}
      secenekler={liste.map((k) => ({ deger: String(k.id), baslik: `${k.kod} · ${k.ad}` }))} />
  );
}

// 4102: doküman no boş bırakılırsa sunucu bölümün sıradaki numarasını verir; yeni form taslak açılır.
function YeniSablon({ acildi }: { acildi: (id: number) => void }) {
  const istemci = useQueryClient();
  const [bilgi, bilgiYaz] = useState<{ kod: string; ad: string; kategoriId: number | null }>({ kod: '', ad: '', kategoriId: null });
  const siradaki = useSiradakiNo(bilgi.kategoriId);
  const ekle = useMutation({
    mutationFn: () => api.post<SablonTasarimCevabi>('/formlar/tasarim/ekle', {
      bilgi: { ...bilgi, yon: 'dikey', dolduranRoller: [], onaylayanRoller: [] },
    }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (c) => {
      istemci.setQueryData(anahtarlar.tasarim(c.id), c);
      void istemci.invalidateQueries({ queryKey: anahtarlar.tasarimListesi });
      void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriler });
      void istemci.invalidateQueries({ queryKey: ['formlar', 'siradaki-no'] });
      acildi(c.id);
    },
  });
  const dolu = bilgi.ad.trim() !== '' && bilgi.kategoriId !== null;
  return (
    <form className="tc-frm-yeni" onSubmit={(e) => { e.preventDefault(); if (dolu) ekle.mutate(); }}>
      <BolumSecimi deger={bilgi.kategoriId} yaz={(kategoriId) => bilgiYaz({ ...bilgi, kategoriId })} />
      <Girdi etiket="Form adı" required maxLength={120} value={bilgi.ad} onChange={(e) => bilgiYaz({ ...bilgi, ad: e.target.value })} />
      <Girdi etiket="Doküman no" maxLength={40} value={bilgi.kod} placeholder={siradaki.data?.numara ?? ''}
        ipucu={siradaki.data ? `Boş bırakılırsa ${siradaki.data.numara} verilir.` : 'Boş bırakılırsa bölümün sıradaki numarası verilir.'}
        onChange={(e) => bilgiYaz({ ...bilgi, kod: e.target.value })} />
      <div className="tc-frm-yeni-dugme"><Dugme tur="birincil" type="submit" simge="plus" disabled={!dolu} yukleniyor={ekle.isPending}>Taslak aç</Dugme></div>
      {ekle.isError && <p className="tc-frm-hata" role="alert">{hataIletisi(ekle.error, 'Şablon açılamadı.')}</p>}
    </form>
  );
}

export function FormTasarlayici() {
  const liste = useTasarimListesi();
  const [secili, seciliYaz] = useState<number | null>(null);
  const [yeni, yeniYaz] = useState(false);
  const id = secili ?? liste.data?.sablonlar[0]?.id ?? null;
  const tasarim = useTasarim(yeni ? null : id);
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Form şablonları alınamadı')} yenile={() => { void liste.refetch(); }} />;
  if (liste.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Form şablonları yükleniyor" />;
  const sablonlar = liste.data.sablonlar;
  return (
    <div className="tc-frm-yigin">
      <div className="tc-frm-ust">
        {sablonlar.length > 0 && !yeni && (
          <Secim etiket="Şablon" value={String(id ?? '')} onChange={(e) => seciliYaz(Number(e.target.value))}
            secenekler={sablonlar.map((s) => ({ deger: String(s.id), baslik: `${s.kod} · ${s.ad} (${DURUM_ADI[s.durum]})` }))} />
        )}
        <Dugme simge={yeni ? 'x' : 'plus'} onClick={() => yeniYaz(!yeni)}>{yeni ? 'Vazgeç' : 'Yeni şablon'}</Dugme>
      </div>
      {yeni || sablonlar.length === 0
        ? <Kart baslik="Yeni şablon"><YeniSablon acildi={(y) => { seciliYaz(y); yeniYaz(false); }} /></Kart>
        : tasarim.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(tasarim.error, 'Şablon alınamadı')} yenile={() => { void tasarim.refetch(); }} />
          : tasarim.data === undefined
            ? <DurumKutusu durum="yukleniyor" mesaj="Şablon yükleniyor" />
            : <Tasarlayici key={`${String(tasarim.data.id)}-${String(tasarim.data.surum)}`} veri={tasarim.data} />}
    </div>
  );
}
