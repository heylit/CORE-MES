import { useState } from 'react';
import { isHatalari, isUyarilari } from '#paylasilan/imza-yetkisi-denetim.ts';
import { GOREVLI_ADLARI, VEKIL_YAZISI } from '#paylasilan/imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI, type ImzaRolu } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { Bant, Dugme, Girdi, OnayPenceresi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { ALT_VEKILLER, VEKIL_SECENEKLERI, bosHucre, formaCevir, govdeyeCevir, type HucreFormu, type IsFormuDegerleri, type Vekil } from './is-formu.ts';
import { anahtarOku, type useTaslakYazma } from './yazma.ts';

const EYLEMLER = [{ deger: '', baslik: 'Yetkisi yok' }, { deger: 'hazirlar', baslik: 'Hazırlar' }, { deger: 'gorus', baslik: 'Görüş verir' }, { deger: 'onaylar', baslik: 'Onaylar' }] as const;
const OLCULER = [{ deger: 'yok', baslik: 'Limit yok' }, { deger: 'tl', baslik: 'Tutar (TL)' }, { deger: 'yuzde', baslik: 'Oran (%)' }] as const;
const OKUNMADI = 'Anlaşılmadı. Örnek: 750 bin, 1,5 milyon ya da 750.000';
const vekilAdi = (v: Vekil): string => (v === 'yok' ? 'Vekili yok, beklenir' : `${VEKIL_YAZISI[v].charAt(0).toLocaleUpperCase('tr')}${VEKIL_YAZISI[v].slice(1)}`);

function HucreSatiri({ rol, h, f, okunmayan, degistir }: { rol: ImzaRolu; h: HucreFormu; f: IsFormuDegerleri; okunmayan: ReadonlySet<string>; degistir: (h: HucreFormu) => void }) {
  const ad = GOREVLI_ADLARI[rol];
  if (h.eylem === 'birinci-imza') return <li className="iy-hucre-formu"><b>{ad}</b><span>Her zaman birinci imza</span></li>;
  const onaylar = h.eylem === 'onaylar';
  const olculu = onaylar && f.olcu !== 'yok';
  const vekiller = VEKIL_SECENEKLERI[rol];
  return (
    <li className="iy-hucre-formu">
      <b>{ad}</b>
      <Secim
        etiket="Ne yapar?" aria-label={`${ad} ne yapar?`} value={h.eylem} secenekler={EYLEMLER}
        onChange={(o) => { const e = EYLEMLER.find((x) => x.deger === o.target.value); if (e) degistir(bosHucre(e.deger, rol)); }}
      />
      {olculu && (
        <Girdi
          etiket={f.olcu === 'tl' ? 'Limit (TL)' : 'Limit (%)'} aria-label={`${ad} limiti`} value={h.sinir} placeholder="Boş: limitsiz" autoComplete="off"
          hata={okunmayan.has(`${rol}.sinir`) ? OKUNMADI : undefined} onChange={(o) => { degistir({ ...h, sinir: o.target.value }); }}
        />
      )}
      {onaylar && f.tur === 'kisiye-gore' && (
        <Girdi etiket="Kim için onaylar?" aria-label={`${ad} kim için onaylar?`} maxLength={80} value={h.altMetin} onChange={(o) => { degistir({ ...h, altMetin: o.target.value }); }} />
      )}
      {onaylar && vekiller.length > 0 && (
        <Secim
          etiket="Yerinde değilse" aria-label={`${ad} yerinde değilse`} value={h.vekil ?? ''} secenekler={vekiller.map((v) => ({ deger: v, baslik: vekilAdi(v) }))}
          {...(h.vekil === null ? { bosSecenek: 'Seçiniz' } : {})}
          onChange={(o) => { const v = vekiller.find((x) => x === o.target.value); if (v) degistir({ ...h, vekil: v, vekilSiniri: '' }); }}
        />
      )}
      {olculu && h.vekil !== null && ALT_VEKILLER.has(h.vekil) && (
        <Girdi
          etiket="Vekilin limiti" aria-label={`${ad} vekilinin limiti`} value={h.vekilSiniri} placeholder={h.sinir.trim() === '' ? 'Boş: sınırsız' : 'Boş: limitin yarısı'} autoComplete="off"
          hata={okunmayan.has(`${rol}.vekilSiniri`) ? OKUNMADI : undefined} onChange={(o) => { degistir({ ...h, vekilSiniri: o.target.value }); }}
        />
      )}
    </li>
  );
}

export function IsFormu({ taslak, is, bolum, yazma, kapat, bitti }: {
  taslak: ImzaRevizyonu;
  // null: yeni iş.
  is: ImzaIsi | null;
  bolum: string;
  yazma: ReturnType<typeof useTaslakYazma>;
  kapat: () => void;
  bitti: (ileti: string) => void;
}) {
  // Pencere açıkken başkası taslağı değiştirirse kayıt reddedilir; açılıştaki sürüm tutulur ki ikinci basış üstüne yazmasın.
  const [anahtar] = useState(() => anahtarOku(taslak));
  const [silinsinMi, silinsinMiYaz] = useState(false);
  const form = useForm<IsFormuDegerleri>({
    ilk: formaCevir(is, bolum),
    kaydet: async (d) => { const y = govdeyeCevir(d).is; await (is === null ? yazma.isEkle(anahtar, y) : yazma.isGuncelle(anahtar, is, y)); },
    basarili: () => { bitti('Taslağa kaydedildi.'); },
    hataIletisi: 'İş kaydedilemedi.',
    alanEsle: (alan) => alan.replace(/^is\./, ''),
  });
  const silme = useForm<{ id: number }>({
    ilk: { id: is?.id ?? 0 }, kaydet: async () => { if (is !== null) await yazma.isSil(anahtar, is); }, basarili: () => { bitti('İş çıkarıldı.'); }, hataIletisi: 'İş çıkarılamadı.',
    hatada: () => { silinsinMiYaz(false); },
  });
  const f = form.degerler;
  const { is: yazim, okunmayan } = govdeyeCevir(f);
  const hatalar = okunmayan.size > 0 ? [OKUNMADI] : isHatalari(yazim);
  const uyarilar = hatalar.length > 0 ? [] : isUyarilari(yazim);
  const genelHata = form.genelHata ?? silme.genelHata;
  const metinIsi = f.tur === 'metin';
  const bolumler = [...new Set(taslak.isler.map((i) => i.bolum))];
  // Ölçü değişince eski limitler başka birimdedir; taşınmaz.
  const olcuDegisti = (olcu: IsFormuDegerleri['olcu']) => {
    form.degistir({ olcu, esik: '', hucreler: Object.fromEntries(IMZA_ROLLERI.map((r) => [r, { ...f.hucreler[r], sinir: '', vekilSiniri: '' }])) as unknown as IsFormuDegerleri['hucreler'] });
  };
  return (
    <Pencere
      acik kapat={kapat} tur="yan" baslik={is === null ? 'Yeni iş' : 'İşi düzenle'}
      alt={(
        <>
          {/* Kaydı durduran neden düğmenin yanında durur; uzun formda aşağıda kalan ileti görünmez. */}
          <p className="iy-hata iy-form-hatasi" role="status">{hatalar[0]}{hatalar.length > 1 && ` (${String(hatalar.length - 1)} eksik daha var)`}</p>
          {is !== null && <Dugme tur="tehlike" simge="trash" onClick={() => { silinsinMiYaz(true); }}>İşi çıkar</Dugme>}
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={hatalar.length > 0} yukleniyor={form.gonderiliyor} onClick={() => { form.gonder(); }}>Taslağa kaydet</Dugme>
        </>
      )}
    >
      <div className="iy-form">
        {genelHata !== null && <Bant ton="hata">{genelHata}</Bant>}
        <div className="tc-form">
          <Girdi etiket="İş" required maxLength={120} {...form.alan('ad')} />
          <Girdi etiket="Bölüm" required maxLength={80} list="iy-bolumler" {...form.alan('bolum')} />
          <datalist id="iy-bolumler">{bolumler.map((b) => <option key={b} value={b} />)}</datalist>
          <Girdi etiket="Açıklama" maxLength={200} {...form.alan('aciklama')} />
          <Girdi etiket="Önce görüşü alınır" maxLength={120} {...form.alan('gorus')} />
          <Girdi etiket="Arama sözcükleri" maxLength={200} ipucu="Ekranda görünmez; iş bu sözcüklerle de bulunur." {...form.alan('aramaSozcukleri')} />
          {f.tur === 'standart' || f.tur === 'cift-sabit' ? (
            <Secim
              etiket="Limit neye göre?" value={f.olcu} secenekler={OLCULER}
              onChange={(o) => { const x = OLCULER.find((y) => y.deger === o.target.value); if (x) olcuDegisti(x.deger); }}
            />
          ) : null}
          {f.tur === 'standart' && f.olcu !== 'yok' && (
            <Girdi
              etiket={f.olcu === 'tl' ? 'Çift imza hangi tutarın üstünde?' : 'Çift imza hangi oranın üstünde?'} placeholder="Boş: çift imza yok" autoComplete="off" value={f.esik}
              hata={okunmayan.has('esik') ? OKUNMADI : undefined} onChange={(o) => { form.degistir({ esik: o.target.value }); }}
            />
          )}
        </div>
        {metinIsi ? <p className="iy-ipucu">Bu işin imza grupları yazıyla anlatılır; burada değişmez.</p> : (
          <section>
            <h3>Kim ne yapar?</h3>
            <ul className="iy-hucre-listesi">
              {IMZA_ROLLERI.map((r) => (
                <HucreSatiri key={r} rol={r} h={f.hucreler[r]} f={f} okunmayan={okunmayan} degistir={(h) => { form.degistir({ hucreler: { ...f.hucreler, [r]: h } }); }} />
              ))}
            </ul>
          </section>
        )}
        {uyarilar.length > 0 && <div role="note" aria-label="Uyarılar">{uyarilar.map((m) => <p key={m} className="iy-neden">{m}</p>)}</div>}
      </div>
      <OnayPenceresi
        acik={silinsinMi} baslik="İş taslaktan çıkarılsın mı?" onayMetni="Çıkar" tehlikeli yukleniyor={silme.gonderiliyor}
        onayla={() => { silme.gonder(); }} vazgec={() => { silinsinMiYaz(false); }}
      >
        <p>{is?.ad} yeni revizyonda olmaz. Yayındaki revizyon değişmez.</p>
      </OnayPenceresi>
    </Pencere>
  );
}
