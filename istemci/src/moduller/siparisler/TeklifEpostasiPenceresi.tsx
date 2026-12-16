import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BELGE_EK_TOPLAM_EN_COK, BELGE_GONDERIM_METIN_EN_UZUN, BELGE_KONU_EN_UZUN } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { TeklifEpostasiGovdesi, TeklifEpostasiHazirligiCevabi, TeklifEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Pencere, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle, kaydet } from '../../ortak/veri/dosya-aktarimi.ts';
import './teklif-epostasi.css';

// 4516 a: teklifi müşteriye e-postayla gönderme penceresi (satın almadaki belge e-postasının satış eşi). Ek, teklif formu penceresinde
// ekranda görünen formun PDF'idir; düzenleme solda, müşterinin göreceği e-posta sağda yan yana durur (dar ekranda altında).
export interface TeklifEpostasiIstegi { teklifId: number; teklifNo: string; surumNo: number; pdf: Uint8Array; pdfAdi: string }

const YUKLEME_KABUL = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,application/pdf,image/png,image/jpeg';
export const boyutMetni = (b: number) => (b < 1024 * 1024 ? `${String(Math.max(1, Math.round(b / 1024)))} KB` : `${(b / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`);
export const ccListesi = (m: string) => m.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
// Sunucudaki kuralın kaba eşi; kesin denetim sunucuda.
export const kimeGecerliMi = (a: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a.trim());

export function TeklifEpostasiPenceresi({ istek, kapat }: { istek: TeklifEpostasiIstegi | null; kapat: () => void }) {
  return (
    <Pencere acik={istek !== null} kapat={kapat} baslik={istek ? `Teklif e-postası · ${istek.teklifNo} · Sürüm ${String(istek.surumNo)}` : 'Teklif e-postası'} tur="tam" genis>
      {istek && <Icerik key={`${String(istek.teklifId)}:${String(istek.surumNo)}`} istek={istek} kapat={kapat} />}
    </Pencere>
  );
}

function Icerik({ istek, kapat }: { istek: TeklifEpostasiIstegi; kapat: () => void }) {
  const hazirlik = useQuery({
    queryKey: ['siparisler', 'teklif', 'eposta', istek.teklifId, istek.surumNo],
    queryFn: () => api.get<TeklifEpostasiHazirligiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta?surumNo=${String(istek.surumNo)}`),
  });
  if (!hazirlik.data) return <DurumKutusu durum={hazirlik.isError ? 'hata' : 'yukleniyor'} hata={hazirlik.error} yenile={() => { void hazirlik.refetch(); }} />;
  return <Form istek={istek} h={hazirlik.data} kapat={kapat} />;
}

interface Yuklenen { ozet: string; ad: string; boyut: number }

function Form({ istek, h, kapat }: { istek: TeklifEpostasiIstegi; h: TeklifEpostasiHazirligiCevabi; kapat: () => void }) {
  const { bildir } = useBildirim();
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

  const taslak = useMutation({
    mutationFn: async () => {
      const ozet = await dosyaYukle(istek.pdf, () => undefined);
      const govde: TeklifEpostasiGovdesi = {
        surumNo: istek.surumNo, kime: kime.trim(), cc: ccListesi(cc), konu, metin, belge: { ozet, ad: istek.pdfAdi },
        sablonEkleri: [...sablonEkleri], yuklenenler: yuklenenler.map(({ ozet: o, ad }) => ({ ozet: o, ad })),
      };
      return api.post<TeklifEpostasiTaslagiCevabi>(`/siparisler/teklifler/${String(istek.teklifId)}/eposta/taslak`, govde, { zamanAsimiMs: 30_000 });
    },
    onSuccess: (c) => {
      kaydet(Uint8Array.from(atob(c.veri), (k) => k.charCodeAt(0)), c.ad, 'message/rfc822');
      bildir('tamam', 'Taslak indirildi; dosyayı açın, e-posta programınızda ekleriyle açılır.');
    },
    onError: (e) => { bildir('hata', e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Taslak hazırlanamadı.')); },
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
      </div>
      <div className="tc-te-eylemler">
        <Dugme onClick={kapat}>Kapat</Dugme>
        <Dugme tur="birincil" simge="mail" disabled={engel !== null || oran !== null} yukleniyor={taslak.isPending} title={engel ?? 'PDF ve seçili eklerle taslak dosyası (.eml) indirilir; açınca e-posta programınızda hazır gelir.'}
          onClick={() => { taslak.mutate(); }}>E-posta programında aç</Dugme>
      </div>
    </div>
  );
}
