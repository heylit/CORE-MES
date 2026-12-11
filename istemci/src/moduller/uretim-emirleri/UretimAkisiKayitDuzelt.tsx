import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { ElleDuzeltmeBilgisi, ElleDuzeltmeGovdesi, ElleHareketSecenekleri, ElleYenidenYazGovdesi } from '#paylasilan/sozlesme/elle-hareket.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Bant, Dugme, Girdi, Menu, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { SAAT_ORNEGI, elleEngelleri, elleZamanCoz, elleZamanMetni, hatadanSonraKimlik, type ElleEngelSatiri } from './uretim-akisi-giris.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';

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

const sayiMi = (m: string): boolean => /^\s*\d{1,9}\s*$/.test(m);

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
    <Pencere acik kapat={kapat} baslik={baslik} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      <div className="tc-emir-form">
        {(bilgi.isError || secenekler.isError) && <Bant ton="hata" rol="alert">{hataIletisi(bilgi.error ?? secenekler.error, 'Satırın bilgisi okunamadı.')}</Bant>}
        {b !== undefined && b.engel !== null && (b.kapanisKilitli ? <KapanisKilidiBandi emirId={b.emirId} engel={b.engel} /> : <Bant ton="uyari">{b.engel}</Bant>)}
        {(b === undefined || s === undefined) && !bilgi.isError && !secenekler.isError && <p>Satırın bilgisi okunuyor…</p>}
      </div>
    </Pencere>
  );
}

// Alanlar satırın kayıtlı değerleriyle dolu gelir; yalnız yanlış olan değiştirilir. Elle girişin Uyarıyla geç engelleri çıkarsa liste
// gösterilir, onaylanınca aynı gövde onayla ve yeni istek kimliğiyle gider (elle girişteki gibi).
function KayitDuzeltFormu({ satir, b, s, tur, baslik, kapat }: {
  satir: UretimAkisiSatiri; b: ElleDuzeltmeBilgisi; s: ElleHareketSecenekleri; tur: 'saglam' | 'hurda'; baslik: string; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [emirId, setEmirId] = useState(String(b.emirId));
  const emir = s.emirler.find((e) => String(e.id) === emirId);
  // Bitmiş (ya da elle girişe kapalı) adıma yeni giriş yazılmaz: satırın adımı seçeneklerde yoksa adım boş gelir, nedeni yazılır;
  // yanlış emre ya da adıma girilen satır yine doğru yere taşınabilir.
  const eskiAdimAcik = s.emirler.find((e) => e.id === b.emirId)?.adimlar.some((a) => a.id === b.kayit.isEmriId && a.tur === 'uretim') === true;
  const [adimId, setAdimId] = useState(eskiAdimAcik && b.kayit.isEmriId !== null ? String(b.kayit.isEmriId) : '');
  const adimlar = (emir?.adimlar ?? []).filter((a) => a.tur === 'uretim');
  const adim = adimlar.find((a) => String(a.id) === adimId);
  const [kisiId, setKisiId] = useState(String(b.kayit.operatorId));
  const [makineId, setMakineId] = useState(b.kayit.makineId === null ? '' : String(b.kayit.makineId));
  const [bas, setBas] = useState(elleZamanMetni(b.kayit.baslangic));
  const [bit, setBit] = useState(elleZamanMetni(b.kayit.bitis));
  const [adet, setAdet] = useState(String(b.adet));
  const [hurdaNedeni, setHurdaNedeni] = useState(b.hurdaNedeniId === null ? '' : String(b.hurdaNedeniId));
  const [neden, setNeden] = useState('');
  const [hata, setHata] = useState<string | null>(null);
  const [engeller, setEngeller] = useState<readonly ElleEngelSatiri[] | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const kilit = useRef(false);
  const kisiler = s.operatorler.filter((k) => adim === undefined || adim.operatorIdleri.includes(k.id));
  const kaydet = async (onay: boolean) => {
    const simdi = new Date();
    const baslangic = elleZamanCoz(bas, simdi);
    const bitis = elleZamanCoz(bit, simdi);
    if (adim === undefined) { setHata('Adımı seçin.'); return; }
    if (kisiId === '') { setHata('Üreteni seçin.'); return; }
    if (baslangic === undefined || bitis === undefined) { setHata(SAAT_ORNEGI); return; }
    if (!sayiMi(adet) || Number(adet) === 0) { setHata('Adet 1 ya da daha büyük tam sayı olmalı.'); return; }
    if (tur === 'hurda' && hurdaNedeni === '') { setHata('Hurda nedenini seçin.'); return; }
    if (neden.trim() === '') { setHata('Düzeltme nedenini yazın.'); return; }
    if (kilit.current) return;
    kilit.current = true;
    const n = Number(adet);
    const govde: ElleYenidenYazGovdesi = {
      sayimId: b.sayimId, neden: neden.trim(), yeni: {
        uretimEmriId: Number(emirId), isEmriId: adim.id, baslangic, bitis, saglam: tur === 'saglam' ? n : 0, hurda: tur === 'hurda' ? n : 0,
        hurdaNedeniId: tur === 'hurda' ? Number(hurdaNedeni) : null, operatorId: Number(kisiId), makineId: makineId === '' ? null : Number(makineId),
        not: null, engelOnayi: onay,
      },
    };
    setGonderiliyor(true);
    // Onaylı yeniden gönderim yeni istek kimliğiyle gider (gövde değişti).
    const k = onay ? yeniIstekKimligi() : kimlik;
    try {
      const c = await tekrarKorumaliGonder((d) => api.post<{ uyari: string | null }>(`/adimli-emirler/${String(b.emirId)}/elle-yeniden-yaz`, govde, d), { istekKimligi: k });
      bildirim.bildir(c.uyari === null ? 'tamam' : 'uyari', `Kayıt düzeltildi: eski satır nötrlendi, doğru satır yazıldı.${c.uyari === null ? '' : ` ${c.uyari}`}`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapat();
    } catch (h) {
      const liste = elleEngelleri(h);
      if (liste !== null) { setEngeller(liste); setHata(null); } else setHata(hataIletisi(h, 'Kayıt düzeltilemedi.'));
      setKimlik(hatadanSonraKimlik(h, k));
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  return (
    <Pencere acik kapat={kapat} baslik={baslik} alt={(
      <>
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} disabled={engeller !== null} onClick={() => { void kaydet(false); }}>Düzeltmeyi yaz</Dugme>
      </>
    )}>
    <div className="tc-emir-form">
      <p>Eski satır nötrlenir, aşağıdaki bilgiyle doğru satır yazılır; ikisi tek işlemdir, biri yazılamazsa hiçbiri yazılmaz.</p>
      {!eskiAdimAcik && (
        <Bant ton="uyari">
          Satırın adımı bitti ya da elle girişe kapalı; bitmiş adıma yeni giriş yazılmaz. Adet yanlışsa Düzelt ile düzeltin; yanlış emre ya da adıma
          girildiyse doğru emri ve adımı seçin.
        </Bant>
      )}
      <div className="tc-ua-form-iki">
        <Secim etiket="Emir" value={emirId} secenekler={[
          ...(emir === undefined ? [{ deger: emirId, baslik: satir.emir?.no ?? emirId }] : []),
          ...s.emirler.map((e) => ({ deger: String(e.id), baslik: `${e.no}${e.parca === null ? '' : ` ${e.parca}`}` })),
        ]} onChange={(o) => { setEmirId(o.target.value); setAdimId(''); setHata(null); }} />
        <Secim etiket="Adım" value={adimId} bosSecenek="Seçin" secenekler={adimlar.map((a) => ({ deger: String(a.id), baslik: `OP ${String(a.opNo)} ${a.ad}` }))}
          onChange={(o) => { setAdimId(o.target.value); setHata(null); }} />
        <Secim etiket="Üreten" value={kisiId} bosSecenek="Seçin" secenekler={kisiler.map((k) => ({ deger: String(k.id), baslik: k.ad }))}
          onChange={(o) => { setKisiId(o.target.value); setHata(null); }} />
        <Secim etiket="Makine" value={makineId} bosSecenek="Adımın makinesi" secenekler={(adim?.makineler ?? []).map((m) => ({ deger: String(m.id), baslik: `${m.kod} ${m.ad}` }))}
          onChange={(o) => { setMakineId(o.target.value); }} />
        <Girdi etiket="Başlangıç" value={bas} ipucu="ör. 08:30 ya da 05.12 08:30" onChange={(o) => { setBas(o.target.value); setHata(null); }} />
        <Girdi etiket="Bitiş" value={bit} onChange={(o) => { setBit(o.target.value); setHata(null); }} />
        <Girdi etiket={tur === 'saglam' ? 'Sağlam' : 'Hurda'} inputMode="numeric" value={adet} onChange={(o) => { setAdet(o.target.value); setHata(null); }} />
        {tur === 'hurda' && (
          <Secim etiket="Hurda nedeni" value={hurdaNedeni} bosSecenek="Seçin" secenekler={b.hurdaNedenleri.map((x) => ({ deger: String(x.id), baslik: x.ad }))}
            onChange={(o) => { setHurdaNedeni(o.target.value); setHata(null); }} />
        )}
        <div className="tc-ua-form-tam">
          <Girdi etiket="Düzeltme nedeni" value={neden} maxLength={200} required onChange={(o) => { setNeden(o.target.value); setHata(null); }} />
        </div>
      </div>
      {engeller !== null && (
        <Bant ton="uyari" baslik="Bu giriş şu engelleri Uyarıyla geçer" eylem={(
          <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} onClick={() => { void kaydet(true); }}>Onaylayıp düzeltmeyi yaz</Dugme>
        )}>
          <ul>{engeller.map((e) => <li key={e.kod}>{e.metin}</li>)}</ul>
        </Bant>
      )}
      {hata !== null && <Bant ton="hata" rol="alert">{hata}</Bant>}
    </div>
    </Pencere>
  );
}
