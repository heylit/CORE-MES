import { forwardRef } from 'react';
import type React from 'react';
import type { TeklifFormuAlanAnahtari, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu } from '#paylasilan/sozlesme/siparisler.ts';
import { FORM_SOZLERI, alanBasilir, alanDegeri, alanEtiketi, alanlariDoldur, formSayisi, formTarihi, hitap } from './teklif-formu.ts';

export interface FormSatiri { id: number; kod: string | null; ad: string; miktar: string; birim: string | null; yerlilik: string | null; birimFiyat: string | null; iskontoluFiyat: string | null; tutar: string | null }
export interface FormVerisi {
  no: string;
  surumNo: number;
  tarih: string;
  gecerlilik: string | null;
  baslik: string;
  paraBirimi: string;
  teslimGun: number | null;
  terminTarihi: string | null;
  odemeKosulu: string | null;
  iskontoOrani: string | null;
  satirlar: readonly FormSatiri[];
  musteri: { ad: string | null; adres: string | null; vergiDairesi: string | null; vergiNo: string | null };
  ilgili: string;
  toplam: { araToplam: string; iskontoTutari: string; kdvHaric: string; kdvOrani: string; kdvTutari: string; genelToplam: string } | null;
  // 4422: "Onaylayan" imzası; sürümün iskonto onayını veren kişi, onay yoksa boş.
  onaylayan?: string | null;
}

interface Ozellikler { dil: TeklifFormuDili; icerik: TeklifFormuIcerigi; kurum: TeklifFormuKurumu; logo: string | null; veri: FormVerisi }

// 3356: imza adı çizginin altındaki ad ya da ünvandır. Eski şablonlarda (varsayılan şablon 'Müşteri onayı') imza adı başlık olarak yazılmıştı;
// onay başlığını tekrarlayan ad basılmaz.
const ONAY_ADLARI = new Set(['müşteri onayı', 'firma onayı', 'onay', 'customer confirmation', 'company confirmation', 'customer approval']);
const imzaAdi = (ad: string): string => (ONAY_ADLARI.has(ad.trim().toLocaleLowerCase('tr')) ? '' : ad);

// A4 teklif formu (3245 d; 4422 düzeni EkoTiger Satış Teklifi formundan, sistemin diliyle). Kâğıt her temada açık renklidir (data-theme="light").
export const TeklifFormuKagidi = forwardRef<HTMLElement, Ozellikler>(function TeklifFormuKagidi({ dil, icerik, kurum, logo, veri }, ref) {
  const z = FORM_SOZLERI[dil];
  // 4422: şablonda yazılmadıysa dilin varsayılanı.
  const gizlilik = icerik.gizlilik?.trim() || z.gizlilik;
  const uyari = icerik.uyari?.trim() || z.kontrolsuzKopya;
  // 3794: alanın etiketi, görünümü ve (metin alanında) bu forma yazılan değeri içerikten gelir.
  const b = (k: TeklifFormuAlanAnahtari) => alanBasilir(icerik, k);
  const e = (k: TeklifFormuAlanAnahtari) => alanEtiketi(icerik, k, dil);
  const musteriAd = alanDegeri(icerik, 'musteriUnvan', veri.musteri.ad);
  const ilgili = hitap(veri.ilgili, musteriAd, dil);
  const doldur = (m: string) => alanlariDoldur(m, {
    musteri: musteriAd ?? '', yetkili: ilgili, teklifNo: veri.no, gecerlilik: formTarihi(veri.gecerlilik, dil),
    teslimGun: veri.teslimGun === null ? '—' : String(veri.teslimGun),
  });
  const giris = doldur(icerik.giris).trim();
  const alt = doldur(icerik.alt).trim();
  const iskontolu = veri.iskontoOrani !== null && Number(veri.iskontoOrani) > 0;
  const kodlu = b('sutunKod') && veri.satirlar.some((s) => s.kod !== null);
  // 3400-3: hiçbir kalemde yerlilik yoksa sütun basılmaz.
  const yerli = b('sutunYerlilik') && veri.satirlar.some((s) => s.yerlilik !== null);
  const iskontoSutunu = iskontolu && b('sutunIskontolu');
  const para = veri.paraBirimi;
  const kurumSatirlari = [kurum.adres, [kurum.telefon && `${z.tel} ${kurum.telefon}`, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi].filter((x) => x !== '');
  const belge = icerik.belge;
  const belgeSatirlari = belge === undefined ? [] : ([[z.dokumanNo, belge.no], [z.yayin, belge.yayin], [z.revTarihi, belge.revTarihi], [z.revNo, belge.revNo]] as const)
    .filter(([, d]) => d.trim() !== '');
  const toplam = veri.toplam;
  const kdvOrani = toplam === null ? null : `%${formSayisi(toplam.kdvOrani, dil, 'miktar')}`;
  const termin = veri.terminTarihi === null ? null : formTarihi(veri.terminTarihi, dil);
  const teslimGun = veri.teslimGun === null ? null : `${String(veri.teslimGun)} ${z.gun}`;
  // Satırdaki teslim: termin varsa tarih, yoksa süre; ikisi de yoksa sütun basılmaz.
  const satirTeslimi = b('kosulTermin') && termin !== null ? termin : b('kosulTeslim') ? teslimGun : null;
  const musteriAdres = alanDegeri(icerik, 'musteriAdres', veri.musteri.adres);
  const vd = alanDegeri(icerik, 'musteriVergiDairesi', veri.musteri.vergiDairesi);
  const vkn = alanDegeri(icerik, 'musteriVergiNo', veri.musteri.vergiNo);
  const et = (l: [TeklifFormuAlanAnahtari, string | null][]) => l.flatMap(([k, d]) => (d === null || !b(k) ? [] : [[k, e(k), d] as const]));
  const kunye = et([
    ['teklifNo', veri.no], ['teklifSurum', String(veri.surumNo)],
    ['teklifTur', alanDegeri(icerik, 'teklifTur', z.satisTeklifi)],
    ['teklifTarih', formTarihi(veri.tarih, dil)], ['teklifGecerlilik', formTarihi(veri.gecerlilik, dil)],
  ]);
  const musteri = et([
    ['musteriUnvan', musteriAd ?? '—'], ['musteriAdres', musteriAdres], ['musteriVergiDairesi', vd], ['musteriVergiNo', vkn],
    ['musteriIlgili', veri.ilgili.trim() === '' ? null : veri.ilgili.trim()],
  ]);
  const odeme = et([['kosulOdeme', veri.odemeKosulu !== null && veri.odemeKosulu.trim() !== '' ? veri.odemeKosulu : null], ['teklifPara', para]]);
  const teslimat = et([
    ['kosulTeslim', teslimGun ?? '—'], ['kosulTermin', termin], ['kosulGecerlilik', formTarihi(veri.gecerlilik, dil)],
    ['teklifKonu', alanDegeri(icerik, 'teklifKonu', veri.baslik)],
  ]);
  const toplamSatirlari = toplam === null ? [] : et([
    ['toplamAra', iskontolu ? formSayisi(toplam.araToplam, dil) : null],
    ['toplamIskonto', iskontolu ? `−${formSayisi(toplam.iskontoTutari, dil)}` : null],
    ['toplamKdvHaric', formSayisi(toplam.kdvHaric, dil)],
    ['toplamKdv', formSayisi(toplam.kdvTutari, dil)],
    ['toplamGenel', `${formSayisi(toplam.genelToplam, dil)} ${para}`],
  ]);
  const toplamEtiketi = (k: TeklifFormuAlanAnahtari, metin: string): string => {
    if (k === 'toplamIskonto') return `${metin} (%${formSayisi(veri.iskontoOrani, dil, 'miktar')})`;
    if (k === 'toplamKdv' && kdvOrani !== null) return `${metin} (${kdvOrani})`;
    return metin;
  };
  // Kalem sütunları: alan ayarıyla gizlenen basılmaz; KDV oranı toplam varken, teslim de değeri varken basılır.
  const sutun = {
    tanim: b('sutunAciklama') || kodlu, miktar: b('sutunMiktar'), birim: b('sutunBirim'), fiyat: b('sutunBirimFiyat'), tutar: b('sutunTutar'),
    kdv: kdvOrani !== null, teslim: satirTeslimi !== null,
  };
  const tanimBasligi = [b('sutunAciklama') ? e('sutunAciklama') : '', kodlu ? e('sutunKod') : ''].filter((x) => x !== '').join(' / ');
  const tutarOncesi = 1 + [sutun.tanim, sutun.miktar, sutun.birim, yerli, sutun.fiyat, iskontoSutunu, sutun.kdv].filter(Boolean).length;
  const sutunSayisi = tutarOncesi + (sutun.tutar ? 1 : 0) + (sutun.teslim ? 1 : 0);
  // Tutar sütunu gizliyse toplamlar son sütuna yazılır.
  const etiketGenisligi = sutun.tutar ? tutarOncesi : sutunSayisi - 1;
  const imzaFirma = b('imzaFirma');
  const imzaMusteri = b('imzaMusteri');
  const imzaVar = imzaFirma || imzaMusteri;
  const kutu = (baslik: string, govde: React.ReactNode) => <section className="tc-tf2-kutu"><h2>{baslik}</h2>{govde}</section>;
  const liste = (l: readonly (readonly [TeklifFormuAlanAnahtari, string, string])[]) => (
    <dl className="tc-tf2-et">{l.map(([k, etiket, d]) => <div key={k}><dt>{etiket}</dt><dd>{d}</dd></div>)}</dl>
  );
  // 4422: EkoTiger Satış Teklifi düzeni. Üst bant (gizlilik, logo, başlık, doküman kutusu; şablonda doküman yoksa firma bilgisi), künye,
  // müşteri / teklifi veren ve ödeme / teslimat kutuları, giriş, kalemler (KDV ve teslim satırda), toplamlar, açıklama ve şartlar, üç imza,
  // alt bilgi. Alan ayarıyla gizlenen ve boş kalan bölüm basılmaz.
  return (
    <article ref={ref} className="tc-tf-kagit tc-tf2" data-theme="light" lang={dil} aria-label={`${z.teklif} ${veri.no}`}>
      <table className="tc-tf2-bant">
        <tbody>
          <tr>
            <td className="tc-tf2-gizlilik-et">{z.gizlilikDerecesi}</td>
            <td className="tc-tf2-gizlilik">{gizlilik}</td>
            <td rowSpan={Math.max(2, belgeSatirlari.length)} className="tc-tf2-ad"><h1 className="tc-tf-baslik">{icerik.baslik}</h1></td>
            {belgeSatirlari.length > 0
              ? <><td className="tc-tf2-belge-et">{belgeSatirlari[0]![0]}</td><td className="tc-tf2-belge">{belgeSatirlari[0]![1]}</td></>
              : <td rowSpan={2} colSpan={2} className="tc-tf2-kurum">{[kurum.unvan, ...kurumSatirlari].map((k) => <span key={k}>{k}</span>)}</td>}
          </tr>
          <tr>
            <td rowSpan={Math.max(1, belgeSatirlari.length - 1)} colSpan={2} className="tc-tf2-logo">
              {logo ? <img className="tc-tf-logo" src={logo} alt="" /> : <span className="tc-tf-logo-yok">{kurum.unvan}</span>}
            </td>
            {belgeSatirlari.length > 1 && <><td className="tc-tf2-belge-et">{belgeSatirlari[1]![0]}</td><td className="tc-tf2-belge">{belgeSatirlari[1]![1]}</td></>}
          </tr>
          {belgeSatirlari.slice(2).map(([etiket, d]) => (
            <tr key={etiket}><td className="tc-tf2-belge-et">{etiket}</td><td className="tc-tf2-belge">{d}</td></tr>
          ))}
        </tbody>
      </table>
      {kunye.length > 0 && <dl className="tc-tf2-kunye">{kunye.map(([k, etiket, d]) => <div key={k}><dt>{etiket}</dt><dd>{d}</dd></div>)}</dl>}
      <div className="tc-tf2-ikili">
        {musteri.length > 0 && kutu(z.musteri, liste(musteri))}
        {kutu(z.teklifiVeren, (
          <div className="tc-tf2-adres">
            <strong>{kurum.unvan}</strong>
            {kurumSatirlari.map((k) => <span key={k}>{k}</span>)}
          </div>
        ))}
        {odeme.length > 0 && kutu(z.odemeVeFiyat, liste(odeme))}
        {teslimat.length > 0 && kutu(z.teslimatVeReferans, liste(teslimat))}
      </div>
      {giris !== '' && <p className="tc-tf2-giris">{giris}</p>}
      <table className="tc-tf2-tablo">
        <thead>
          <tr>
            <th className="tc-tf2-no">#</th>
            {sutun.tanim && <th>{tanimBasligi}</th>}
            {sutun.miktar && <th className="tc-tf-sag">{e('sutunMiktar')}</th>}
            {sutun.birim && <th>{e('sutunBirim')}</th>}
            {yerli && <th className="tc-tf-sag">{e('sutunYerlilik')}</th>}
            {sutun.fiyat && <th className="tc-tf-sag">{e('sutunBirimFiyat')}</th>}
            {iskontoSutunu && <th className="tc-tf-sag">{e('sutunIskontolu')}</th>}
            {sutun.kdv && <th className="tc-tf-sag">{z.kdvOrani}</th>}
            {sutun.tutar && <th className="tc-tf-sag">{`${e('sutunTutar')} (${para})`}</th>}
            {sutun.teslim && <th className="tc-tf-sag">{z.teslimTarihi}</th>}
          </tr>
        </thead>
        <tbody>
          {veri.satirlar.map((s, i) => (
            <tr key={s.id}>
              <td className="tc-tf2-no">{i + 1}</td>
              {sutun.tanim && (
                <td>
                  {b('sutunAciklama') && <strong className="tc-tf2-kalem">{s.ad}</strong>}
                  {kodlu && s.kod !== null && <span className="tc-tf2-kod">{s.kod}</span>}
                </td>
              )}
              {sutun.miktar && <td className="tc-tf-sag">{formSayisi(s.miktar, dil, 'miktar')}</td>}
              {sutun.birim && <td>{s.birim ?? ''}</td>}
              {yerli && <td className="tc-tf-sag">{s.yerlilik === null ? '' : `%${formSayisi(s.yerlilik, dil, 'miktar')}`}</td>}
              {sutun.fiyat && (
                <td className="tc-tf-sag">
                  {formSayisi(s.birimFiyat, dil, 'fiyat')}
                  {iskontolu && !iskontoSutunu && <small className="tc-tf2-isk">{`${z.isk} %${formSayisi(veri.iskontoOrani, dil, 'miktar')}`}</small>}
                </td>
              )}
              {iskontoSutunu && <td className="tc-tf-sag">{formSayisi(s.iskontoluFiyat, dil, 'fiyat')}</td>}
              {sutun.kdv && <td className="tc-tf-sag">{kdvOrani}</td>}
              {sutun.tutar && <td className="tc-tf-sag"><strong>{formSayisi(s.tutar, dil)}</strong></td>}
              {sutun.teslim && <td className="tc-tf-sag">{satirTeslimi}</td>}
            </tr>
          ))}
        </tbody>
        {toplamSatirlari.length > 0 && (
          <tfoot>
            {toplamSatirlari.map(([k, etiket, d]) => (
              <tr key={k} {...(k === 'toplamGenel' ? { className: 'tc-tf2-genel' } : {})}>
                <th colSpan={etiketGenisligi}>{toplamEtiketi(k, etiket)}</th>
                <td>{d}</td>
                {sutun.tutar && sutun.teslim && <td />}
              </tr>
            ))}
          </tfoot>
        )}
      </table>
      {(alt !== '' || icerik.sartlar.length > 0) && (
        <div className="tc-tf2-ikili">
          {alt !== '' && kutu(z.aciklama, <p>{alt}</p>)}
          {icerik.sartlar.length > 0 && kutu(z.teklifSartlari, <ol className="tc-tf2-sartlar">{icerik.sartlar.map((s, i) => <li key={`${String(i)}-${s}`}>{s}</li>)}</ol>)}
        </div>
      )}
      {imzaVar && (
        <div className="tc-tf2-imzalar">
          {imzaFirma && kutu(e('imzaFirma'), <><strong>{imzaAdi(icerik.imza1) || kurum.unvan}</strong><div className="tc-tf2-imza">{z.imza}</div></>)}
          {imzaFirma && kutu(z.onaylayan, <><strong>{veri.onaylayan ?? ''}</strong><div className="tc-tf2-imza">{z.imza}</div></>)}
          {imzaMusteri && kutu(e('imzaMusteri'), <><strong>{imzaAdi(icerik.imza2) || (musteriAd ?? '')}</strong><span className="tc-tf2-soluk">{z.adSoyadTarih}</span><div className="tc-tf2-imza">{z.kaseImza}</div></>)}
        </div>
      )}
      <footer className="tc-tf2-alt">
        <strong className="tc-tf2-gizlilik">{gizlilik}</strong>
        <span>{`${z.olusturan.replace('{KURUM}', kurum.unvan)} ${veri.no} · ${z.surum} ${String(veri.surumNo)} · `}<span className="tc-tf2-gizlilik">{uyari}</span></span>
      </footer>
    </article>
  );
});
