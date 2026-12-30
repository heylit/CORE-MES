import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleDuzeltmeBilgisi, ElleDuzeltmeGovdesi, ElleHareketSecenekleri, ElleYenidenYazGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Bant, Dugme, FormKarti, Girdi, Menu, OzetliForm, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import { elleEngelleri, elleZamanCoz, type ElleEngelSatiri } from './uretim-akisi-giris.ts';
import {
  adimiBul, duzeltmeHatalari, duzeltmeOzeti, kayitliDegerler, secenegeUydur, uretenler, uretimAdimlari, type DuzeltmeAlani, type DuzeltmeDegerleri,
} from './kayit-duzelt-formu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import './uretim-ekle-formu.css';

// 4401: satırdaki Düzelt'in yanında "Diğer düzeltmeler". Kaydı düzelt (D2) yanlış emir, adım, kişi, makine ya da saatle girilen satırı
// doğru bilgiyle yeniden yazar: doğru giriş ve eski satırın nötrü tek işlemdir. Nötrle satırı sıfırlar (adımın sayacından düşer, stok olayı ters yazılır);
// kayıt silinmez, satır "Geri alındı" olarak kalır ve düzeltme kim, ne zaman, neden ile defterdedir. Engel (kapanış onaylı, yetki)
// pencerede sunucudan okunur: satır başına önceden sorgu atılmaz.
type Pencereler = 'notr' | 'kayit' | null;

export function UretimAkisiKayitDuzelt({ satir, sayimId, tur }: { satir: UretimAkisiSatiri; sayimId: number; tur: 'saglam' | 'hurda' }) {
  const [acik, setAcik] = useState<Pencereler>(null);
  const adi = `${zamanMetni(satir.zaman) ?? ''} ${tur === 'saglam' ? 'Sağlam' : 'Hurda'} ${String((tur === 'saglam' ? satir.saglam : satir.hurda) ?? '')}`.trim();
  return (
    <>
      <Menu etiket={`Diğer düzeltmeler: ${adi}`} ipucu="Diğer düzeltmeler" ogeler={[
        { anahtar: 'kayit', baslik: 'Kaydı düzelt (emir, adım, kişi, saat)', simge: 'edit', sec: () => { setAcik('kayit'); } },
        { anahtar: 'notr', baslik: 'Nötrle (satırı sıfırla)', simge: 'rotate', sec: () => { setAcik('notr'); } },
      ]} />
      {acik === 'notr' && <NotrlePenceresi satir={satir} sayimId={sayimId} adi={adi} kapat={() => { setAcik(null); }} />}
      {acik === 'kayit' && <KayitDuzeltPenceresi satir={satir} sayimId={sayimId} tur={tur} kapat={() => { setAcik(null); }} />}
    </>
  );
}

export function KapanisKilidiBandi({ emirId, engel }: { emirId: number; engel: string }) {
  return (
    <Bant ton="uyari" eylem={<Link className="tc-ua-baglanti" to={`/uretim-emirleri/kapanis?emir=${String(emirId)}`}>Kapanışı geri aç</Link>}>{engel}</Bant>
  );
}

function NotrlePenceresi({ satir, sayimId, adi, kapat }: { satir: UretimAkisiSatiri; sayimId: number; adi: string; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const bilgi = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-duzeltme', sayimId] as const,
    queryFn: () => api.get<ElleDuzeltmeBilgisi>(`/adimli-emirler/elle-duzeltme/${String(sayimId)}`),
    // Engel ve kapanış kilidi her açılışta sunucudan: kapanan pencerenin eski cevabı yeniden gösterilmez.
    gcTime: 0,
  });
  const [neden, setNeden] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kimlik] = useState(yeniIstekKimligi);
  // Çift tık: bekleme durumu bir sonraki çizimde gelir; araya düşen ikinci tık ikinci istek göndermez.
  const kilit = useRef(false);
  const b = bilgi.data;
  const engel = b?.engel ?? null;
  const onayla = async () => {
    if (b === undefined || engel !== null) return;
    if (neden.trim() === '') { setHata('Nötrleme nedenini yazın.'); return; }
    if (kilit.current) return;
    kilit.current = true;
    setGonderiliyor(true);
    const govde: ElleDuzeltmeGovdesi = { sayimId, adet: 0, hurdaNedeniId: null, neden: neden.trim(), notr: true };
    try {
      await tekrarKorumaliGonder((d) => api.post(`/adimli-emirler/${String(b.emirId)}/elle-duzeltme`, govde, d), { istekKimligi: kimlik });
      bildirim.bildir('tamam', `${adi}: nötrlendi; satır "Geri alındı" olarak kaldı.`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (h) {
      setHata(hataIletisi(h, 'Nötrlenemedi.'));
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const baslik = `Nötrle: ${satir.emir?.no ?? ''}${satir.adim === null ? '' : ` · OP ${String(satir.adim.opNo)}`}`;
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={(
      <>
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="rotate" yukleniyor={gonderiliyor} disabled={b === undefined || engel !== null}
          onClick={() => { void onayla(); }}>Nötrle</Dugme>
      </>
    )}>
      <div className="tc-emir-form">
        <p>
          {b === undefined ? adi : `${zamanMetni(satir.zaman) ?? ''} ${b.tur === 'saglam' ? 'Sağlam' : 'Hurda'} ${String(b.adet)}`} satırı sıfırlanır:
          adımın sayacından düşer, stok olayı ters yazılır. Satır silinmez, "Geri alındı" olarak kalır.
        </p>
        {bilgi.isError && <Bant ton="hata" rol="alert">{hataIletisi(bilgi.error, 'Satırın durumu okunamadı.')}</Bant>}
        {b !== undefined && engel !== null && (b.kapanisKilitli
          ? <KapanisKilidiBandi emirId={b.emirId} engel={engel} />
          : <Bant ton="uyari">{engel}</Bant>)}
        <Girdi etiket="Nötrleme nedeni" value={neden} maxLength={200} required autoFocus disabled={engel !== null}
          onChange={(o) => { setNeden(o.target.value); setHata(null); }} />
        {hata !== null && <Bant ton="hata" rol="alert">{hata}</Bant>}
      </div>
    </Pencere>
  );
}

const CEVAP_GELMEDI = 'Cevap gelmedi, düzeltme yazılmış olabilir. Değerleri değiştirmeden yeniden basın ya da satıra bakın.';

function KayitDuzeltPenceresi({ satir, sayimId, tur, kapat }: { satir: UretimAkisiSatiri; sayimId: number; tur: 'saglam' | 'hurda'; kapat: () => void }) {
  const bilgi = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-duzeltme', sayimId] as const,
    queryFn: () => api.get<ElleDuzeltmeBilgisi>(`/adimli-emirler/elle-duzeltme/${String(sayimId)}`),
    // Engel ve kapanış kilidi her açılışta sunucudan: kapanan pencerenin eski cevabı yeniden gösterilmez.
    gcTime: 0,
  });
  const secenekler = useQuery({
    queryKey: [...anahtarlar.hepsi, 'uretim-akisi', 'elle-hareket-secenekleri'] as const,
    queryFn: () => api.get<ElleHareketSecenekleri>('/adimli-emirler/elle-hareket/secenekler'),
  });
  const baslik = `Kaydı düzelt: ${zamanMetni(satir.zaman) ?? ''} ${tur === 'saglam' ? 'Sağlam' : 'Hurda'}`;
  const b = bilgi.data;
  const s = secenekler.data;
  if (b !== undefined && s !== undefined && b.engel === null) return <KayitDuzeltFormu satir={satir} b={b} s={s} tur={tur} baslik={baslik} kapat={kapat} />;
  // Bilgi gelene dek ya da satır düzeltilemiyorsa (kapanış onaylı, yetki): neden ve kapanış bağlantısı, form yok.
  return (
    <Pencere acik kapat={kapat} baslik={baslik} tur="yan" simge="edit" alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-emir-form">
        {(bilgi.isError || secenekler.isError) && <Bant ton="hata" rol="alert">{hataIletisi(bilgi.error ?? secenekler.error, 'Satırın bilgisi okunamadı.')}</Bant>}
        {b !== undefined && b.engel !== null && (b.kapanisKilitli ? <KapanisKilidiBandi emirId={b.emirId} engel={b.engel} /> : <Bant ton="uyari">{b.engel}</Bant>)}
        {(b === undefined || s === undefined) && !bilgi.isError && !secenekler.isError && <p>Satırın bilgisi okunuyor…</p>}
      </div>
    </Pencere>
  );
}

// Alanlar satırın kayıtlı değerleriyle dolu gelir; yalnız yanlış olan değiştirilir. Elle girişin Uyarıyla geç engelleri çıkarsa liste
// gösterilir; onaylanınca aynı gövde onayla ve yeni istek kimliğiyle gider. Bir alan değişince liste kalkar: onay yalnız görülen kayıt içindir.
function KayitDuzeltFormu({ satir, b, s, tur, baslik, kapat }: {
  satir: UretimAkisiSatiri; b: ElleDuzeltmeBilgisi; s: ElleHareketSecenekleri; tur: 'saglam' | 'hurda'; baslik: string; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [d, setD] = useState(() => secenegeUydur(s, kayitliDegerler(b)));
  // Bitmiş (ya da elle girişe kapalı) adıma yeni giriş yazılmaz: satırın adımı seçeneklerde yoksa adım boş gelir, nedeni yazılır;
  // yanlış emre ya da adıma girilen satır yine doğru yere taşınabilir.
  const eskiAdimAcik = adimiBul(s, kayitliDegerler(b)) !== undefined;
  const [ret, setRet] = useState<string | null>(null);
  const [engeller, setEngeller] = useState<readonly ElleEngelSatiri[] | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [hataNo, setHataNo] = useState(0);
  // Sonucu bilinmeyen gövde yeniden basılınca aynı kimlikle gider; yazılmışsa sunucu ilk cevabı döner, "zaten nötr" demez.
  const bilinmeyen = useRef<{ govde: string; kimlik: string } | null>(null);
  const kilit = useRef(false), cevap = useRef<HTMLDivElement>(null);
  const cevapVar = ret !== null || engeller !== null;
  useEffect(() => {
    if (gonderiliyor || !cevapVar) return;
    cevap.current?.scrollIntoView?.({ block: 'start' });
    cevap.current?.focus({ preventScroll: true });
  }, [gonderiliyor, cevapVar]);
  const adim = adimiBul(s, d);
  const hatalar = duzeltmeHatalari(d, tur, new Date());
  const h = (a: DuzeltmeAlani): string | undefined => (hataNo > 0 ? hatalar[a] : undefined);
  const yaz = (yeni: Partial<DuzeltmeDegerleri>) => { setD((x) => secenegeUydur(s, { ...x, ...yeni })); setEngeller(null); setRet(null); };
  const kaydet = async (onay: boolean) => {
    if (kilit.current) return;
    if (adim === undefined || Object.keys(hatalar).length > 0) { setHataNo((n) => n + 1); return; }
    kilit.current = true;
    const simdi = new Date(), n = Number(d.adet);
    const govde: ElleYenidenYazGovdesi = {
      sayimId: b.sayimId, neden: d.neden.trim(), yeni: {
        uretimEmriId: Number(d.emir), isEmriId: adim.id, baslangic: elleZamanCoz(d.baslangic, simdi) ?? null, bitis: elleZamanCoz(d.bitis, simdi) ?? null,
        saglam: tur === 'saglam' ? n : 0, hurda: tur === 'hurda' ? n : 0,
        hurdaNedeniId: tur === 'hurda' ? Number(d.hurdaNedeni) : null, operatorId: Number(d.ureten), makineId: d.makine === '' ? null : Number(d.makine),
        not: null, engelOnayi: onay,
      },
    };
    const anahtar = JSON.stringify(govde);
    const kimlik = bilinmeyen.current?.govde === anahtar ? bilinmeyen.current.kimlik : yeniIstekKimligi();
    setGonderiliyor(true);
    try {
      const c = await tekrarKorumaliGonder((o) => api.post<{ uyari: string | null }>(`/adimli-emirler/${String(b.emirId)}/elle-yeniden-yaz`, govde, o), { istekKimligi: kimlik });
      bildirim.bildir(c.uyari === null ? 'tamam' : 'uyari', `Kayıt düzeltildi: eski satır nötrlendi, doğru satır yazıldı.${c.uyari === null ? '' : ` ${c.uyari}`}`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (x) {
      const liste = elleEngelleri(x), belirsiz = yenidenDenenebilirMi(x);
      bilinmeyen.current = belirsiz ? { govde: anahtar, kimlik } : null;
      if (liste !== null) { setEngeller(liste); setRet(null); } else setRet(belirsiz ? CEVAP_GELMEDI : hataIletisi(x, 'Kayıt düzeltilemedi.'));
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  const eskiEmir = s.emirler.some((e) => String(e.id) === d.emir) ? [] : [{ deger: d.emir, baslik: satir.emir?.no ?? 'Kapanmış emir' }];
  const makineKalkti = b.kayit.makineId !== null && d.makine === '' && adim !== undefined && String(adim.id) === String(b.kayit.isEmriId) && !adim.makineler.some((m) => m.id === b.kayit.makineId);
  return (
    <Pencere acik kapat={kapat} baslik={baslik} tur="yan" formlu simge="edit">
      <OzetliForm
        ozet={duzeltmeOzeti({ d, b, s, tur, emirNo: satir.emir?.no ?? null, simdi: new Date(), engelVar: engeller !== null })}
        gonder={() => { void kaydet(false); }} vazgec={kapat} suruyor={gonderiliyor} kapali={engeller !== null} hataNo={hataNo} kaydetAdi="Düzeltmeyi yaz"
      >
        {cevapVar && (
          <div ref={cevap} tabIndex={-1} className="tc-ue-cevap">
            {ret !== null && <Bant ton="hata" rol="alert">{ret}</Bant>}
            {engeller !== null && (
              <Bant ton="uyari" baslik="Bu giriş şu engelleri Uyarıyla geçer" eylem={(
                <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} onClick={() => { void kaydet(true); }}>Onaylayıp düzeltmeyi yaz</Dugme>
              )}>
                <ul>{engeller.map((e) => <li key={e.kod}>{e.metin}</li>)}</ul>
              </Bant>
            )}
          </div>
        )}
        <p className="tc-ue-kalan">Eski satır nötrlenir, doğrusu yazılır; biri yazılamazsa ikisi de yazılmaz.</p>
        {!eskiAdimAcik && (
          <Bant ton="uyari">
            Satırın adımı bitti ya da elle girişe kapalı; bitmiş adıma yeni giriş yazılmaz. Adet yanlışsa Düzelt ile düzeltin; yanlış emre ya da adıma
            girildiyse doğru emri ve adımı seçin.
          </Bant>
        )}
        <FormKarti simge="flag" baslik="Doğru kayıt">
          <div className="tc-ozf-alanlar tc-ue-duzelt">
            <div data-git="emir"><Secim etiket="Emir" required value={d.emir} secenekler={[...eskiEmir, ...s.emirler.map((e) => ({ deger: String(e.id), baslik: `${e.no}${e.parca === null ? '' : ` ${e.parca}`}` }))]}
              onChange={(o) => { yaz({ emir: o.target.value, adim: '' }); }} /></div>
            <div data-git="adim"><Secim etiket="Adım" required value={d.adim} bosSecenek="Seçin" hata={h('adim')} secenekler={uretimAdimlari(s, d.emir).map((a) => ({ deger: String(a.id), baslik: `OP ${String(a.opNo)} ${a.ad}` }))}
              onChange={(o) => { yaz({ adim: o.target.value, makine: '' }); }} /></div>
            <div data-git="ureten"><Secim etiket="Üreten" required value={d.ureten} bosSecenek="Seçin" hata={h('ureten')} secenekler={uretenler(s, adim).map((k) => ({ deger: String(k.id), baslik: k.ad }))}
              onChange={(o) => { yaz({ ureten: o.target.value }); }} /></div>
            <div data-git="makine"><Secim etiket="Makine" value={d.makine} bosSecenek="Adımın makinesi" secenekler={(adim?.makineler ?? []).map((m) => ({ deger: String(m.id), baslik: `${m.kod} ${m.ad}` }))}
              ipucu={makineKalkti ? 'Kayıtlı makine bu adımda artık yok; adımın makinesi yazılır.' : undefined} onChange={(o) => { yaz({ makine: o.target.value }); }} /></div>
            <div data-yarim="" data-git="baslangic"><Girdi etiket="Başlangıç" autoComplete="off" value={d.baslangic} hata={h('baslangic')} ipucu="ör. 08:30 ya da 05.12 08:30" onChange={(o) => { yaz({ baslangic: o.target.value }); }} /></div>
            <div data-yarim="" data-git="bitis"><Girdi etiket="Bitiş" autoComplete="off" value={d.bitis} hata={h('bitis')} onChange={(o) => { yaz({ bitis: o.target.value }); }} /></div>
            <div data-git="adet"><Girdi etiket={tur === 'saglam' ? 'Sağlam' : 'Hurda'} required inputMode="numeric" autoComplete="off" value={d.adet} hata={h('adet')} onChange={(o) => { yaz({ adet: o.target.value }); }} /></div>
            {tur === 'hurda' && <div data-git="hurdaNedeni"><Secim etiket="Hurda nedeni" required value={d.hurdaNedeni} bosSecenek="Seçin" hata={h('hurdaNedeni')} secenekler={b.hurdaNedenleri.map((x) => ({ deger: String(x.id), baslik: x.ad }))}
              onChange={(o) => { yaz({ hurdaNedeni: o.target.value }); }} /></div>}
            <div data-git="neden" {...(tur === 'hurda' ? { 'data-tam': '' } : {})}><Girdi etiket="Düzeltme nedeni" value={d.neden} maxLength={200} required hata={h('neden')} onChange={(o) => { yaz({ neden: o.target.value }); }} /></div>
          </div>
        </FormKarti>
      </OzetliForm>
    </Pencere>
  );
}
