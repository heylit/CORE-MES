import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { BELGE_EK_TOPLAM_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeGonderimSatiri } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { TeklifEpostasiGecmisiCevabi, TeklifEpostasiGovdesi, TeklifEpostasiHazirligiCevabi, TeklifEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, OnayPenceresi, Pencere, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle, kaydet } from '../../ortak/veri/dosya-aktarimi.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi, yenidenDenenebilirMi } from '../../ortak/veri/istek-kimligi.ts';
import './teklif-epostasi.css';

// 4516 a: teklifi müşteriye e-postayla gönderme penceresi (satın almadaki belge e-postasının satış eşi). Ek, teklif formu penceresinde
// ekranda görünen formun PDF'idir; düzenleme solda, müşterinin göreceği e-posta sağda yan yana durur (dar ekranda altında).
export interface TeklifEpostasiIstegi { teklifId: number; teklifNo: string; surumNo: number; pdf: Uint8Array; pdfAdi: string }

const YUKLEME_KABUL = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,application/pdf,image/png,image/jpeg';
export const boyutMetni = (b: number) => (b < 1024 * 1024 ? `${String(Math.max(1, Math.round(b / 1024)))} KB` : `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`);
export const ccListesi = (m: string) => m.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
// Sunucudaki kuralın kaba eşi; kesin denetim sunucuda.
export const kimeGecerliMi = (a: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a.trim());

const DURUM: Record<BelgeGonderimSatiri['durum'], { metin: string; ton: 'bilgi' | 'tamam' | 'hata' }> = {
  bekliyor: { metin: 'Sırada', ton: 'bilgi' }, gonderildi: { metin: 'Gönderildi', ton: 'tamam' }, gonderilemedi: { metin: 'Gönderilemedi', ton: 'hata' },
};
const zaman = (z: string) => new Date(z).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
const gecmisAnahtari = (teklifId: number) => ['siparisler', 'teklif', 'eposta-gecmis', teklifId] as const;

export function TeklifEpostasiPenceresi({ istek, kapat }: { istek: TeklifEpostasiIstegi | null; kapat: () => void }) {
  return (
    <Pencere acik={istek !== null} kapat={kapat} baslik={istek ? `Teklif e-postası · ${istek.teklifNo} · Sürüm ${String(istek.surumNo)}` : 'Teklif e-postası'} tur="tam" genis>
      {istek && <Icerik key={`${String(istek.teklifId)}:${String(istek.surumNo)}`} istek={istek} kapat={kapat} />}
    </Pencere>
  );
}

function Icerik({ istek, kapat }: { istek: TeklifEpostasiIstegi; kapat: () => void }) {
  const hazirlik = useQuery({
    queryKey: ['siparisler', 'teklif', 'eposta', istek.teklifId, istek.surumNo] as const,
    queryFn: () => api.get<TeklifEpostasiHazirligiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta?surumNo=${String(istek.surumNo)}`),
  });
  if (!hazirlik.data) return <DurumKutusu durum={hazirlik.isError ? 'hata' : 'yukleniyor'} hata={hazirlik.error} yenile={() => { void hazirlik.refetch(); }} />;
  return <Form istek={istek} h={hazirlik.data} kapat={kapat} />;
}

interface Yuklenen { ozet: string; ad: string; boyut: number }

function Form({ istek, h, kapat }: { istek: TeklifEpostasiIstegi; h: TeklifEpostasiHazirligiCevabi; kapat: () => void }) {
  const { bildir } = useBildirim();
  const istemci = useQueryClient();
  const [onay, onayYaz] = useState(false);
  // Sonucu bilinmeyen gönderim (ağ, zaman aşımı) aynı kimlikle yinelenir; sunucu reddederse ya da gönderim girerse yeni kimlik.
  const kimlik = useRef<string | null>(null);
  const pdfOzeti = useRef<string | null>(null);
  const gecmis = useQuery({
    queryKey: gecmisAnahtari(istek.teklifId),
    queryFn: () => api.get<TeklifEpostasiGecmisiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta/gecmis`),
    refetchInterval: (q) => (q.state.data?.gonderimler.some((g) => g.durum === 'bekliyor') ? 5000 : false),
  });
  const [kime, kimeYaz] = useState(h.kime ?? '');
  const [cc, ccYaz] = useState(h.cc.join(', '));
  const [konu, konuYaz] = useState(h.konu);
  const [metin, metinYaz] = useState(h.metin);
  const [sablonEkleri, sablonEkleriYaz] = useState<Set<string>>(() => new Set(h.sablonEkleri.map((e) => e.ozet)));
  const [yuklenenler, yuklenenlerYaz] = useState<Yuklenen[]>([]);
  const [oran, oranYaz] = useState<number | null>(null);
  const toplam = istek.pdf.length + h.sablonEkleri.filter((e) => sablonEkleri.has(e.ozet)).reduce((t, e) => t + e.boyut, 0) + yuklenenler.reduce((t, e) => t + e.boyut, 0);
  const asim = toplam > BELGE_EK_TOPLAM_EN_COK;
  const kimeTamam = kimeGecerliMi(kime);
  const kimeFarkli = h.kime !== null && kime.trim().toLowerCase() !== h.kime.toLowerCase();

  const govdeKur = async (): Promise<TeklifEpostasiGovdesi> => {
    pdfOzeti.current ??= await dosyaYukle(istek.pdf, () => undefined);
    return {
      surumNo: istek.surumNo, kime: kime.trim(), cc: ccListesi(cc), konu, metin, belge: { ozet: pdfOzeti.current, ad: istek.pdfAdi },
      sablonEkleri: [...sablonEkleri], yuklenenler: yuklenenler.map(({ ozet: o, ad }) => ({ ozet: o, ad })),
    };
  };
  // İndirmeden sonra değişen içerik: inen dosya eskidir, satır yeniden indirmeyi söyler. Seçim sırası içerik sayılmaz.
  const taslakIcerigi = JSON.stringify([kime.trim(), ccListesi(cc), konu, metin, [...sablonEkleri].sort(), yuklenenler]);
  const taslak = useMutation({
    mutationFn: async (_icerik: string) => api.post<TeklifEpostasiTaslagiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta/taslak`, await govdeKur(), { zamanAsimiMs: 30_000 }),
    onSuccess: (c) => {
      kaydet(Uint8Array.from(atob(c.veri), (k) => k.charCodeAt(0)), c.ad, 'message/rfc822');
    },
    onError: (e) => { bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'E-posta indirilemedi.')); },
  });
  const gonder = useMutation({
    mutationFn: async () => {
      const govde = await govdeKur();
      kimlik.current ??= yeniIstekKimligi();
      return tekrarKorumaliGonder(
        (d) => api.post<TeklifEpostasiGecmisiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta/gonder`, govde, { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }),
        { istekKimligi: kimlik.current, zamanAsimiMs: 30_000 },
      );
    },
    onSuccess: (c) => {
      kimlik.current = null;
      onayYaz(false);
      istemci.setQueryData(gecmisAnahtari(istek.teklifId), c);
      yuklenenlerYaz([]);
      bildir('tamam', `Teklif ${kime.trim()} adresine gönderim sırasına alındı.`);
    },
    onError: (e) => {
      onayYaz(false);
      if (!yenidenDenenebilirMi(e)) kimlik.current = null;
      bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'E-posta gönderilemedi.'));
      void istemci.invalidateQueries({ queryKey: ['siparisler', 'teklif', 'eposta', istek.teklifId, istek.surumNo] });
    },
  });
  const yukle = async (d: File | null): Promise<void> => {
    if (d === null) return;
    oranYaz(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await d.arrayBuffer()), oranYaz);
      yuklenenlerYaz((l) => (l.some((x) => x.ozet === ozet) ? l : [...l, { ozet, ad: d.name, boyut: d.size }]));
    } catch (e) {
      bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Yükleme kesildi; yeniden seçin.'));
    } finally {
      oranYaz(null);
    }
  };
  const pdfAc = () => {
    const adres = URL.createObjectURL(new Blob([new Uint8Array(istek.pdf)], { type: 'application/pdf' }));
    window.open(adres, '_blank', 'noopener');
    setTimeout(() => { URL.revokeObjectURL(adres); }, 60_000);
  };
  const ekler = [
    { ad: istek.pdfAdi, boyut: istek.pdf.length, belge: true },
    ...h.sablonEkleri.filter((e) => sablonEkleri.has(e.ozet)).map((e) => ({ ad: e.ad, boyut: e.boyut, belge: false })),
    ...yuklenenler.map((e) => ({ ad: e.ad, boyut: e.boyut, belge: false })),
  ];
  const engel = !kimeTamam ? 'Kime adresini yazın.' : konu.trim() === '' ? 'Konuyu yazın.' : asim ? `Eklerin toplamı ${boyutMetni(toplam)}; en çok ${boyutMetni(BELGE_EK_TOPLAM_EN_COK)}.` : null;

  return (
    <div className="tc-te">
      <div className="tc-te-govde">
      <div className="tc-te-yan">
        <form className="tc-te-form" aria-label="E-postayı düzenle" onSubmit={(e) => { e.preventDefault(); }}>
          <div className="tc-te-kime">
            <Girdi etiket="Kime" type="email" required autoComplete="off" value={kime} onChange={(e) => { kimeYaz(e.target.value); }}
              {...(kime.trim() !== '' && !kimeTamam ? { hata: 'Geçerli bir e-posta adresi yazın.' } : {})}
              ipucu={h.kime === null ? 'Müşteri kartında e-posta yok; adresi yazın.' : kimeFarkli ? `Müşteri kartındaki adres: ${h.kime}` : 'Müşteri kartındaki adres; değiştirebilirsiniz.'} />
            {kimeFarkli && h.kime !== null && <Dugme simge="rotate" onClick={() => { kimeYaz(h.kime ?? ''); }}>Karttaki adrese dön</Dugme>}
          </div>
          <Girdi etiket="CC" value={cc} onChange={(e) => { ccYaz(e.target.value); }} ipucu="Virgülle ayırın." />
          <Girdi etiket="Konu" value={konu} required maxLength={BELGE_KONU_EN_UZUN} onChange={(e) => { konuYaz(e.target.value); }} />
          <CokSatir etiket="Metin" rows={9} value={metin} maxLength={BELGE_GONDERIM_METIN_EN_UZUN} onChange={(e) => { metinYaz(e.target.value); }} />
          <fieldset className="tc-te-ekler" disabled={oran !== null || taslak.isPending}>
            <legend>Ekler</legend>
            <div className="tc-te-ek">
              <IsaretKutusu etiket={`${istek.pdfAdi} (${boyutMetni(istek.pdf.length)})`} checked disabled readOnly />
              <Dugme simge="eye" onClick={pdfAc} aria-label="Teklif PDF'ini aç">Aç</Dugme>
            </div>
            {h.sablonEkleri.map((e) => (
              <IsaretKutusu key={e.ozet} etiket={`${e.ad} (${boyutMetni(e.boyut)}, şablondan)`} checked={sablonEkleri.has(e.ozet)}
                onChange={(x) => { const acik = x.target.checked; sablonEkleriYaz((s) => { const y = new Set(s); if (acik) y.add(e.ozet); else y.delete(e.ozet); return y; }); }} />
            ))}
            {yuklenenler.map((e) => (
              <div key={e.ozet} className="tc-te-ek">
                <span>{`${e.ad} (${boyutMetni(e.boyut)})`}</span>
                <Dugme simge="trash" aria-label={`${e.ad} çıkar`} onClick={() => { yuklenenlerYaz((l) => l.filter((x) => x.ozet !== e.ozet)); }} />
              </div>
            ))}
            <Girdi etiket="Bilgisayardan dosya ekle" type="file" accept={YUKLEME_KABUL}
              onChange={(e) => { const d = e.target.files?.[0] ?? null; e.target.value = ''; void yukle(d); }}
              ipucu={`PDF, resim ya da Office dosyası. Toplam ${boyutMetni(toplam)}, en çok ${boyutMetni(BELGE_EK_TOPLAM_EN_COK)}.`} />
            {oran !== null && <span className="tc-te-yukleme"><progress max={1} value={oran} aria-label="Yükleniyor" />{`Yükleniyor %${String(Math.round(oran * 100))}`}</span>}
          </fieldset>
        </form>
        <div className="tc-te-sag">
        <article className="tc-te-oniz" aria-label="E-postanın ön izlemesi">
          <header className="tc-te-oniz-bas">
            <h3 className="tc-te-oniz-konu">{konu.trim() || '(Konu yok)'}</h3>
            <dl className="tc-te-oniz-kim">
              <dt>Kime</dt><dd>{kime.trim() === '' ? 'Kime yazılmadı' : `${h.firma} <${kime.trim()}>`}</dd>
              {ccListesi(cc).length > 0 && <><dt>CC</dt><dd>{ccListesi(cc).join(', ')}</dd></>}
            </dl>
          </header>
          <div className="tc-te-oniz-metin">{metin}</div>
          <footer className="tc-te-oniz-ekler">
            <p className="tc-te-oniz-ek-baslik">{`${String(ekler.length)} ek · ${boyutMetni(toplam)}`}</p>
            <ul aria-label="Ekler">
              {ekler.map((e) => (
                <li key={`${e.ad}:${String(e.boyut)}`} className="tc-te-oniz-ek">
                  <Simge ad="file" />
                  <span className="tc-te-oniz-ek-ad">{e.ad}<small>{boyutMetni(e.boyut)}</small></span>
                  {e.belge && <Dugme simge="eye" onClick={pdfAc} aria-label={`${e.ad} aç`}>Aç</Dugme>}
                </li>
              ))}
            </ul>
          </footer>
        </article>
        <Gecmis gecmis={gecmis} />
        </div>
      </div>
      {h.engel !== null && <p className="tc-te-not" role="note">{`Sistemden gönderilemez: ${h.engel} E-postayı indirip kendi programınızdan gönderebilirsiniz.`}</p>}
      </div>
      <div className="tc-te-eylemler">
        {taslak.isSuccess && <p className="tc-te-indi" role="status">{taslak.variables === taslakIcerigi
          ? 'İnen dosyayı açın; e-posta programınızda taslak olarak gelir. Göndermeden önce ekleri kontrol edin.'
          : 'Değişiklik yaptınız; inen dosya eski. Yeniden indirin.'}</p>}
        <Dugme onClick={kapat}>Kapat</Dugme>
        <Dugme simge="download" disabled={engel !== null || oran !== null} yukleniyor={taslak.isPending} title={engel ?? 'E-posta, PDF ve seçili eklerle dosya (.eml) olarak iner; açınca e-posta programınızda taslak gelir.'}
          onClick={() => { taslak.mutate(taslakIcerigi); }}>E-postayı indir ve aç</Dugme>
        <Dugme tur="birincil" simge="mail" disabled={engel !== null || h.engel !== null || oran !== null} yukleniyor={gonder.isPending} title={engel ?? h.engel ?? undefined}
          onClick={() => { onayYaz(true); }}>Gönder</Dugme>
      </div>
      <OnayPenceresi acik={onay} baslik="E-posta gönderilsin mi?" onayMetni="Gönder" yukleniyor={gonder.isPending}
        onayla={() => { gonder.mutate(); }} vazgec={() => { onayYaz(false); }}>
        <p>{`Teklif ${istek.teklifNo} · Sürüm ${String(istek.surumNo)}, ${kime.trim()} adresine gönderilsin mi?`}</p>
        {kimeFarkli && <p className="tc-te-uyari" role="note">{`Bu adres müşteri kartındakinden (${h.kime ?? ''}) farklı.`}</p>}
      </OnayPenceresi>
    </div>
  );
}

function Gecmis({ gecmis }: { gecmis: UseQueryResult<TeklifEpostasiGecmisiCevabi> }) {
  return (
    <section className="tc-te-gecmis" aria-label="Gönderim geçmişi">
      <h3>Gönderim geçmişi</h3>
      {!gecmis.data ? <DurumKutusu durum={gecmis.isError ? 'hata' : 'yukleniyor'} hata={gecmis.error} yenile={() => { void gecmis.refetch(); }} />
        : gecmis.data.gonderimler.length === 0 ? <p className="tc-te-bos">Bu teklif henüz e-postayla gönderilmedi.</p>
          : (
            <ul>
              {gecmis.data.gonderimler.map((g) => (
                <li key={g.id}>
                  <Rozet ton={DURUM[g.durum].ton}>{DURUM[g.durum].metin}</Rozet>
                  <span>{`${zaman(g.zaman)}, ${g.kisi}: ${g.belgeNo}, ${g.kime} adresine, ${String(g.ekler.length)} ek`}{g.cc.length > 0 ? `, CC ${g.cc.join(', ')}` : ''}</span>
                  {g.neden && <small>{g.neden}</small>}
                </li>
              ))}
            </ul>
          )}
    </section>
  );
}
